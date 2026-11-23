import { randomBytes } from 'node:crypto';
import { NoiseIkSession, toBase64Url, fromBase64Url } from '../vendor/remote-crypto/index.js';
import type { DeviceIdentity } from './identity.js';
import { deviceDescriptorSchema, idSchema, channelSchema, securePacketSchema, MAX_PACKET_BYTES, MAX_PLAINTEXT_BYTES, MAX_FRAME_JSON_BYTES, MAX_CONTROL_BYTES, validateControlMessage, type ControlMessage, type DeviceDescriptor, type Channel } from './protocol.js';

export interface SecurePeerOptions {
  identity: DeviceIdentity;
  peer: DeviceDescriptor;
  connectionId: string;
  role: 'initiator' | 'responder';
  channel: Channel;
  send: (packet: unknown) => Promise<void>;
  onMessage: (message: ControlMessage) => void;
  onError: (error: Error) => void;
}
const HEADER_BYTES = 25;
const CHUNK_BYTES = MAX_PLAINTEXT_BYTES - HEADER_BYTES;
const HANDSHAKE_TIMEOUT = 10000;
const ASSEMBLY_TIMEOUT = 5000;
interface Assembly { id: Buffer; total: number; count: number; next: number; received: number; chunks: Buffer[]; timer: ReturnType<typeof setTimeout> }
export class SecurePeer {
  private readonly noise: NoiseIkSession;
  private started = false;
  private closed = false;
  private established = false;
  private sendChain: Promise<void> = Promise.resolve();
  private receiveChain: Promise<void> = Promise.resolve();
  private outgoing = 0;
  private outgoingBytes = 0;
  private incoming = 0;
  private incomingBytes = 0;
  private assembly?: Assembly;
  private timer?: ReturnType<typeof setTimeout>;
  private readyPromise: Promise<void>;
  private resolveReady!: () => void;
  private rejectReady!: (error: Error) => void;
  private activeSends = new Set<(error: Error) => void>();
  constructor(private readonly options: SecurePeerOptions) {
    deviceDescriptorSchema.parse({ id: options.identity.id, name: options.identity.name, publicKey: options.identity.publicKey });
    deviceDescriptorSchema.parse(options.peer);
    idSchema.parse(options.connectionId);
    channelSchema.parse(options.channel);
    if (options.role !== 'initiator' && options.role !== 'responder') throw new Error('Invalid Noise role');
    if (options.identity.id === options.peer.id) throw new Error('Cannot connect an identity to itself');
    const host = options.role === 'responder' ? options.identity.id : options.peer.id;
    const client = options.role === 'initiator' ? options.identity.id : options.peer.id;
    const prologue = new TextEncoder().encode(`DSH-DESKTOP-LINK/v1\0connection=${options.connectionId}\0host=${host}\0client=${client}\0channel=${options.channel}`);
    this.noise = new NoiseIkSession({ role: options.role, localPrivateKey: options.identity.privateKey, localPublicKey: options.identity.publicKey, remotePublicKey: options.peer.publicKey, prologue });
    this.readyPromise = new Promise((resolve, reject) => { this.resolveReady = resolve; this.rejectReady = reject; });
    // A timeout before any application send must not produce an unhandled rejection.
    void this.readyPromise.catch(() => {});
  }
  get ready(): boolean { return this.established && !this.closed; }
  async start(): Promise<void> {
    if (this.closed) throw new Error('Secure peer is closed');
    if (this.started) return this.readyPromise;
    this.started = true;
    this.timer = setTimeout(() => this.fail(new Error('Noise handshake timed out')), HANDSHAKE_TIMEOUT);
    this.timer.unref?.();
    try {
      if (this.options.role === 'initiator') await this.transmit({ kind: 'handshake', data: toBase64Url(this.noise.writeHandshake()) });
    } catch (error) { this.fail(asError(error)); throw error; }
    return this.readyPromise;
  }
  receive(packet: unknown): Promise<void> {
    if (this.closed) return Promise.reject(new Error('Secure peer is closed'));
    let parsed: ReturnType<typeof securePacketSchema.parse>;
    let size: number;
    try {
      size = Buffer.byteLength(JSON.stringify(packet));
      if (size > MAX_PACKET_BYTES) throw new Error('Secure packet exceeds limit');
      parsed = securePacketSchema.parse(packet);
      // Decode now to require canonical input before queue admission.
      fromBase64Url(parsed.data);
      if (this.incoming >= 128 || this.incomingBytes + size > 8 * 1024 * 1024) throw new Error('Secure receive queue overflow');
    } catch (error) { this.fail(asError(error)); return Promise.reject(error); }
    this.incoming++;
    this.incomingBytes += size;
    const task = this.receiveChain.then(async () => {
      if (this.closed) throw new Error('Secure peer is closed');
      if (!this.started) throw new Error('Secure peer has not started');
      const bytes = fromBase64Url(parsed.data);
      if (parsed.kind === 'handshake') {
        if (this.ready) throw new Error('Unexpected handshake after ready');
        if (this.noise.readHandshake(bytes).byteLength !== 0) throw new Error('Unexpected Noise handshake payload');
        if (!this.noise.complete && this.noise.canWriteHandshake) await this.transmit({ kind: 'handshake', data: toBase64Url(this.noise.writeHandshake()) });
        if (this.noise.complete) this.markReady();
      } else {
        if (!this.ready) throw new Error('Encrypted data received before handshake ready');
        this.receiveFragment(this.noise.decrypt(bytes));
      }
    }).catch(error => { this.fail(asError(error)); throw error; }).finally(() => { this.incoming--; this.incomingBytes -= size; });
    this.receiveChain = task.catch(() => {});
    return task;
  }
  send(message: ControlMessage): Promise<void> {
    if (this.closed) return Promise.reject(new Error('Secure peer is closed'));
    let bytes: Buffer;
    try {
      const validated = validateControlMessage(message);
      if ((validated.type === 'frame') !== (this.options.channel === 'media')) throw new Error('Message sent on wrong channel');
      bytes = Buffer.from(JSON.stringify(validated));
      if (!this.started) throw new Error('Secure peer has not started');
      const maximum = this.options.channel === 'control' ? 256 * 1024 : 8 * 1024 * 1024;
      if (this.outgoing >= (this.options.channel === 'control' ? 64 : 4) || this.outgoingBytes + bytes.length > maximum) throw new Error('Secure send queue overflow');
    } catch (error) { return Promise.reject(error); }
    this.outgoing++;
    this.outgoingBytes += bytes.length;
    const task = this.sendChain.then(async () => {
      await this.readyPromise;
      if (this.closed) throw new Error('Secure peer is closed');
      const id = randomBytes(16);
      const count = Math.ceil(bytes.length / CHUNK_BYTES);
      for (let index = 0; index < count; index++) {
        if (this.closed) throw new Error('Secure peer is closed');
        const part = bytes.subarray(index * CHUNK_BYTES, (index + 1) * CHUNK_BYTES);
        const plaintext = Buffer.alloc(HEADER_BYTES + part.length);
        plaintext[0] = 1;
        id.copy(plaintext, 1);
        plaintext.writeUInt16BE(index, 17);
        plaintext.writeUInt16BE(count, 19);
        plaintext.writeUInt32BE(bytes.length, 21);
        part.copy(plaintext, HEADER_BYTES);
        await this.transmit({ kind: 'data', data: toBase64Url(this.noise.encrypt(plaintext)) });
      }
    }).catch(error => { this.fail(asError(error)); throw error; }).finally(() => { this.outgoing--; this.outgoingBytes -= bytes.length; });
    this.sendChain = task.catch(() => {});
    return task;
  }
  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const cancel of this.activeSends) cancel(new Error('Secure peer closed during send'));
    this.activeSends.clear();
    this.established = false;
    if (this.timer) clearTimeout(this.timer);
    if (this.assembly) clearTimeout(this.assembly.timer);
    this.assembly = undefined;
    this.rejectReady(new Error('Secure peer closed'));
    this.noise.destroy();
  }
  private markReady(): void {
    if (this.closed) throw new Error('Secure peer closed during handshake');
    this.established = true;
    if (this.timer) clearTimeout(this.timer);
    this.resolveReady();
  }
  private async transmit(packet: unknown): Promise<void> {
    if (this.closed) throw new Error('Secure peer is closed');
    if (Buffer.byteLength(JSON.stringify(packet)) > MAX_PACKET_BYTES) throw new Error('Encrypted packet exceeds limit');
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancel!: (error: Error) => void;
    try {
      await Promise.race([
        this.options.send(packet),
        new Promise<never>((_resolve, reject) => {
          cancel = reject;
          this.activeSends.add(cancel);
          timer = setTimeout(() => reject(new Error('Secure packet send timed out')), 5000);
          timer.unref?.();
        }),
      ]);
    } finally { if (timer) clearTimeout(timer); this.activeSends.delete(cancel); }
  }
  private receiveFragment(raw: Uint8Array): void {
    const bytes = Buffer.from(raw);
    if (bytes.length <= HEADER_BYTES || bytes.length > MAX_PLAINTEXT_BYTES || bytes[0] !== 1) throw new Error('Invalid fragment');
    const id = bytes.subarray(1, 17);
    const index = bytes.readUInt16BE(17), count = bytes.readUInt16BE(19), total = bytes.readUInt32BE(21);
    const limit = this.options.channel === 'media' ? MAX_FRAME_JSON_BYTES : MAX_CONTROL_BYTES;
    if (total < 1 || total > limit || count !== Math.ceil(total / CHUNK_BYTES) || index >= count) throw new Error('Invalid fragment bounds');
    const part = bytes.subarray(HEADER_BYTES);
    if (part.length !== Math.min(CHUNK_BYTES, total - index * CHUNK_BYTES)) throw new Error('Invalid fragment length');
    if (!this.assembly) {
      if (index !== 0) throw new Error('Missing first fragment');
      const timer = setTimeout(() => this.fail(new Error('Fragment assembly timed out')), ASSEMBLY_TIMEOUT);
      timer.unref?.();
      this.assembly = { id: Buffer.from(id), total, count, next: 0, received: 0, chunks: [], timer };
    }
    const assembly = this.assembly;
    if (!assembly.id.equals(id) || assembly.total !== total || assembly.count !== count || assembly.next !== index) throw new Error('Interleaved or out-of-order fragment');
    assembly.chunks.push(Buffer.from(part));
    assembly.received += part.length;
    assembly.next++;
    if (assembly.next !== count) return;
    clearTimeout(assembly.timer);
    this.assembly = undefined;
    if (assembly.received !== total) throw new Error('Incomplete message');
    const message = validateControlMessage(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(assembly.chunks, total))));
    if ((message.type === 'frame') !== (this.options.channel === 'media')) throw new Error('Message received on wrong channel');
    this.options.onMessage(message);
  }
  private fail(error: Error): void {
    if (this.closed) return;
    this.close();
    try { this.options.onError(error); } catch { /* Do not turn a consumer callback into an unhandled rejection. */ }
  }
}
function asError(error: unknown): Error { return error instanceof Error ? error : new Error('Secure peer failed'); }
