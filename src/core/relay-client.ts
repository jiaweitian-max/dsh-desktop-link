import { WebSocket } from 'ws';
import type { DeviceIdentity } from './identity.js';
import { SecurePeer } from './secure-peer.js';
import { PROTOCOL_VERSION, MAX_PACKET_BYTES, deviceDescriptorSchema, idSchema, parseBoundedJSON, relayServerMessageSchema, validateControlMessage, type DeviceDescriptor, type ControlMessage, type Channel } from './protocol.js';

export interface RelayClientOptions {
  url: string; token: string; identity: DeviceIdentity;
  /** Node-owned current Remote preview only; never an arbitrary Host override. */
  localHostHeader?: string;
  trustedPeers: () => DeviceDescriptor[];
  onDevices: (devices: DeviceDescriptor[]) => void;
  onPeer: (peer: DeviceDescriptor, channel: Channel, secure: SecurePeer) => void;
  onMessage: (peerId: string, message: ControlMessage) => void;
  onDisconnect: (peerId?: string) => void;
  onError: (error: Error) => void;
}
interface PeerLink { id: string; peer: DeviceDescriptor; channel: Channel; secure: SecurePeer }
interface Pending { resolve: () => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout>; promise: Promise<void> }
export class RelayClient {
  private readonly url: string;
  private readonly localHostHeader?: string;
  private socket?: WebSocket;
  private catalog: DeviceDescriptor[] = [];
  private links = new Map<string, PeerLink>();
  private pending = new Map<string, Pending>();
  // Relay forwarding and disconnect acknowledgments can cross in flight. Drop only
  // packets for bounded recently retired link IDs, never for a new unknown link.
  private retired = new Map<string, number>();
  private connecting?: Promise<void>;
  private connected = false;
  private closing = false;
  private receiveChain = Promise.resolve();
  private queued = 0;
  private queuedBytes = 0;
  constructor(private readonly options: RelayClientOptions) {
    const url = new URL(options.url);
    const loopback = ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname);
    if ((url.protocol !== 'wss:' && !(url.protocol === 'ws:' && loopback)) || url.username || url.password || url.search || url.hash || url.pathname !== '/desktop-link/v1') throw new Error('Relay requires WSS; ws is allowed only on exact loopback hosts with /desktop-link/v1 and no URL credentials');
    if (options.localHostHeader !== undefined) {
      // URL parsing normalizes alternate IPv4 forms and strips default ports.
      // Require the adapter's original literal authority too, not just hostname.
      const literal = /^ws:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})\/desktop-link\/v1$/.exec(options.url);
      const port = url.port || '80';
      if (!literal || literal[1] !== port || url.protocol !== 'ws:' || url.hostname !== '127.0.0.1'
        || !/^dsh-[a-f0-9]{48}\.localhost:[1-9][0-9]{0,4}$/.test(options.localHostHeader)
        || options.localHostHeader.slice(options.localHostHeader.lastIndexOf(':') + 1) !== port) {
        throw new Error('Local Host override requires ws://127.0.0.1 and exact dsh-48hex.localhost:samePort');
      }
      // Copy the validated value: later caller mutation must not change headers.
      this.localHostHeader = options.localHostHeader;
    }
    if (options.token.length < 32 || options.token.length > 4096 || !/^[\x21-\x7e]+$/.test(options.token)) throw new Error('Relay token must contain at least 32 nonspace printable characters');
    deviceDescriptorSchema.parse({ id: options.identity.id, name: options.identity.name, publicKey: options.identity.publicKey });
    this.url = url.toString();
  }
  get devices(): DeviceDescriptor[] { return this.catalog.map(device => ({ ...device })); }
  connect(): Promise<void> {
    if (this.connected) return Promise.resolve();
    if (this.connecting) return this.connecting;
    if (this.closing) return Promise.reject(new Error('Relay client has been closed'));
    const headers: Record<string, string> = { Authorization: `Bearer ${this.options.token}` };
    if (this.localHostHeader !== undefined) headers.Host = this.localHostHeader;
    const socket = new WebSocket(this.url, { headers, maxPayload: MAX_PACKET_BYTES, perMessageDeflate: false, handshakeTimeout: 10000 });
    this.socket = socket;
    const promise = new Promise<void>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => { rejectOnce(new Error('Relay registration timed out')); socket.terminate(); }, 10000);
      timer.unref?.();
      const rejectOnce = (error: Error) => { if (!settled) { settled = true; clearTimeout(timer); reject(error); } };
      socket.on('open', () => {
        const { id, name, publicKey } = this.options.identity;
        void this.sendWire({ type: 'hello', version: PROTOCOL_VERSION, device: { id, name, publicKey } }).catch(error => { rejectOnce(error); this.fail(error); });
      });
      socket.on('error', () => { const error = new Error('Relay WebSocket connection failed'); rejectOnce(error); this.report(error); });
      socket.on('close', () => {
        rejectOnce(new Error('Relay closed before registration'));
        if (this.socket !== socket) return;
        this.socket = undefined;
        this.connected = false;
        this.connecting = undefined;
        this.clearAll(new Error('Relay disconnected'));
        this.catalog = [];
        this.callback(() => this.options.onDevices([]));
        this.callback(() => this.options.onDisconnect());
      });
      socket.on('message', (raw, binary) => {
        let message: ReturnType<typeof relayServerMessageSchema.parse>;
        let length: number;
        try {
          if (binary) throw new Error('Unexpected binary relay message');
          const bytes = Array.isArray(raw) ? Buffer.concat(raw) : Buffer.from(raw as ArrayBuffer);
          length = bytes.length;
          message = relayServerMessageSchema.parse(parseBoundedJSON(bytes));
          if (this.queued >= 128 || this.queuedBytes + length > 8 * 1024 * 1024) throw new Error('Relay receive queue overflow');
        } catch (error) { this.fail(asError(error)); return; }
        this.queued++; this.queuedBytes += length;
        this.receiveChain = this.receiveChain.then(async () => {
          if (this.socket !== socket) return;
          if (message.type === 'welcome') {
            if (this.connected || settled) throw new Error('Unexpected relay welcome');
            this.connected = true; settled = true; clearTimeout(timer); resolve(); return;
          }
          if (!this.connected) throw new Error('Relay sent a message before welcome');
          await this.handle(message);
        }).catch(error => this.fail(asError(error))).finally(() => { this.queued--; this.queuedBytes -= length; });
      });
    });
    this.connecting = promise;
    void promise.catch(() => { if (this.connecting === promise) this.connecting = undefined; });
    return promise;
  }
  requestPeer(peerId: string): Promise<void> {
    try {
      idSchema.parse(peerId);
      if (!this.connected) throw new Error('Relay is not connected');
      const device = this.catalog.find(item => item.id === peerId);
      if (!device || !this.pinned(device)) throw new Error('Peer must be online and explicitly pinned before connecting');
      if (this.pairReady(peerId)) return Promise.resolve();
      const existing = this.pending.get(peerId);
      if (existing) return existing.promise;
      if (this.pending.size >= 8) throw new Error('Too many pending peers');
      let resolve!: () => void, reject!: (error: Error) => void;
      const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
      const timer = setTimeout(() => {
        const error = new Error('Peer channels timed out');
        this.rejectPending(peerId, error);
        void this.disconnectPeer(peerId).catch(() => {});
      }, 15000);
      timer.unref?.();
      this.pending.set(peerId, { promise, resolve, reject, timer });
      void this.sendWire({ type: 'connect', peerId, channel: 'control' }).catch(error => { this.rejectPending(peerId, asError(error)); this.fail(asError(error)); });
      return promise;
    } catch (error) { return Promise.reject(error); }
  }
  async send(peerId: string, message: ControlMessage): Promise<void> {
    const validated = validateControlMessage(message);
    const channel = validated.type === 'frame' ? 'media' : 'control';
    const link = [...this.links.values()].find(item => item.peer.id === peerId && item.channel === channel);
    if (!link || !link.secure.ready || !this.pairReady(peerId)) throw new Error('Both peer channels must be ready before sending');
    if (!this.pinned(link.peer)) { await this.disconnectPeer(peerId); throw new Error('Peer pin no longer matches'); }
    await link.secure.send(validated);
  }
  async disconnectPeer(peerId: string): Promise<void> {
    const links = [...this.links.values()].filter(link => link.peer.id === peerId);
    this.rejectPending(peerId, new Error('Peer disconnected'));
    for (const link of links) { this.retire(link.id); this.links.delete(link.id); link.secure.close(); }
    if (links.length) this.callback(() => this.options.onDisconnect(peerId));
    if (this.connected && links.length) await this.sendWire({ type: 'disconnect', connectionId: links[0]!.id });
  }
  async close(): Promise<void> {
    if (this.closing) return;
    this.closing = true;
    this.connected = false;
    this.clearAll(new Error('Relay client closed'));
    const socket = this.socket;
    if (!socket || socket.readyState === WebSocket.CLOSED) return;
    await new Promise<void>(resolve => {
      const timer = setTimeout(() => { socket.terminate(); resolve(); }, 1000);
      timer.unref?.();
      socket.once('close', () => { clearTimeout(timer); resolve(); });
      if (socket.readyState === WebSocket.CONNECTING) socket.terminate();
      else socket.close(1000, 'Closed');
    });
  }
  private async handle(message: ReturnType<typeof relayServerMessageSchema.parse>): Promise<void> {
    if (message.type === 'devices') {
      const ids = new Set(message.devices.map(device => device.id));
      if (ids.size !== message.devices.length || ids.has(this.options.identity.id)) throw new Error('Invalid relay catalog');
      this.catalog = message.devices;
      this.callback(() => this.options.onDevices(this.devices));
      return;
    }
    if (message.type === 'link') {
      if (this.links.has(message.connectionId)) throw new Error('Duplicate relay link');
      if (!this.pinned(message.peer) || message.peer.id === this.options.identity.id || this.links.size >= 16) {
        this.retire(message.connectionId);
        await this.sendWire({ type: 'disconnect', connectionId: message.connectionId });
        this.rejectPending(message.peer.id, new Error('Peer is not explicitly pinned'));
        this.report(new Error('Refused a link from an untrusted peer'));
        return;
      }
      if ([...this.links.values()].some(link => link.peer.id === message.peer.id && link.channel === message.channel)) throw new Error('Duplicate peer channel');
      if (message.channel === 'media') {
        const control = [...this.links.values()].find(link => link.peer.id === message.peer.id && link.channel === 'control');
        if (!control) throw new Error('Media arrived before secure control');
        // The remote may receive the final control handshake before this ws.send
        // callback settles. Wait for that bounded start, not a racy ready snapshot.
        await control.secure.start();
        if (!this.links.has(control.id) || !control.secure.ready) throw new Error('Control closed while establishing media');
      }
      const secure = new SecurePeer({
        identity: this.options.identity, peer: message.peer, connectionId: message.connectionId, role: message.role, channel: message.channel,
        send: packet => this.sendWire({ type: 'packet', connectionId: message.connectionId, packet }),
        onMessage: payload => {
          if (!this.pinned(message.peer)) { void this.disconnectPeer(message.peer.id).catch(() => {}); return; }
          this.callback(() => this.options.onMessage(message.peer.id, payload));
        },
        onError: error => { this.report(error); this.rejectPending(message.peer.id, error); void this.disconnectPeer(message.peer.id).catch(() => {}); },
      });
      this.links.set(message.connectionId, { id: message.connectionId, peer: message.peer, channel: message.channel, secure });
      void secure.start().then(async () => {
        if (!this.links.has(message.connectionId) || !this.pinned(message.peer)) return;
        this.callback(() => this.options.onPeer({ ...message.peer }, message.channel, secure));
        if (message.channel === 'control' && message.role === 'initiator') await this.sendWire({ type: 'connect', peerId: message.peer.id, channel: 'media' });
        if (this.pairReady(message.peer.id)) {
          const pending = this.pending.get(message.peer.id);
          if (pending) { clearTimeout(pending.timer); this.pending.delete(message.peer.id); pending.resolve(); }
        }
      }).catch(error => {
        // A retired handshake must not reject a new request for the same peer.
        if (!this.links.has(message.connectionId)) return;
        this.report(asError(error)); this.rejectPending(message.peer.id, asError(error)); void this.disconnectPeer(message.peer.id).catch(() => {});
      });
      return;
    }
    if (message.type === 'packet') {
      const link = this.links.get(message.connectionId);
      if (!link) {
        const retiredAt = this.retired.get(message.connectionId);
        if (retiredAt !== undefined && Date.now() - retiredAt < 15000) return;
        throw new Error('Packet for unknown relay link');
      }
      if (!this.pinned(link.peer)) { await this.disconnectPeer(link.peer.id); return; }
      await link.secure.receive(message.packet);
      return;
    }
    if (message.type === 'disconnected') {
      const link = this.links.get(message.connectionId);
      if (!link) return;
      this.clearPeer(link.peer.id, new Error('Peer link disconnected'));
      return;
    }
    if (message.type === 'error') {
      const error = new Error(`Relay rejected request: ${message.code}`);
      if (message.peerId) this.rejectPending(message.peerId, error);
      this.report(error);
    }
  }
  private pinned(peer: DeviceDescriptor): boolean {
    return this.options.trustedPeers().some(item => item.id === peer.id && item.publicKey === peer.publicKey);
  }
  private pairReady(peerId: string): boolean {
    return (['control','media'] as const).every(channel => [...this.links.values()].some(link => link.peer.id === peerId && link.channel === channel && link.secure.ready));
  }
  private rejectPending(peerId: string, error: Error): void {
    const pending = this.pending.get(peerId);
    if (!pending) return;
    this.pending.delete(peerId); clearTimeout(pending.timer); pending.reject(error);
  }
  private clearPeer(peerId: string, error: Error): void {
    let hadLink = false;
    for (const link of [...this.links.values()]) if (link.peer.id === peerId) { hadLink = true; this.retire(link.id); this.links.delete(link.id); link.secure.close(); }
    this.rejectPending(peerId, error);
    if (hadLink) this.callback(() => this.options.onDisconnect(peerId));
  }
  private clearAll(error: Error): void {
    const peers = new Set([...this.links.values()].map(link => link.peer.id));
    for (const peer of peers) this.clearPeer(peer, error);
    for (const peer of [...this.pending.keys()]) this.rejectPending(peer, error);
  }
  private retire(id: string): void {
    const now = Date.now();
    for (const [key, time] of this.retired) if (now - time >= 15000) this.retired.delete(key);
    if (this.retired.size >= 128) this.retired.delete(this.retired.keys().next().value!);
    this.retired.set(id, now);
  }
  private sendWire(message: unknown): Promise<void> {
    const socket = this.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN) return Promise.reject(new Error('Relay socket unavailable'));
    const raw = JSON.stringify(message);
    if (Buffer.byteLength(raw) > MAX_PACKET_BYTES || socket.bufferedAmount + Buffer.byteLength(raw) > 512 * 1024) {
      const error = new Error('Relay send backpressure limit'); this.fail(error); return Promise.reject(error);
    }
    return new Promise((resolve, reject) => socket.send(raw, error => error ? reject(new Error('Relay packet send failed')) : resolve()));
  }
  private fail(error: Error): void { this.report(error); this.clearAll(error); this.socket?.terminate(); }
  private report(error: Error): void { try { this.options.onError(error); } catch { /* External errors do not escape event handlers. */ } }
  private callback(callback: () => void): void { try { callback(); } catch (error) { this.fail(asError(error)); } }
}
function asError(error: unknown): Error { return error instanceof Error ? error : new Error('Relay operation failed'); }
