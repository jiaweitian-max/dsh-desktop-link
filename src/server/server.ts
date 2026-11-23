import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { timingSafeEqual, randomUUID } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { PROTOCOL_VERSION, MAX_PACKET_BYTES, deviceDescriptorSchema, parseBoundedJSON, relayClientMessageSchema, type DeviceDescriptor, type Channel } from '../core/protocol.js';

export interface RelayServerOptions { token: string; host?: string; port?: number; bootstrap?: DeviceDescriptor }
interface Client { socket: WebSocket; device?: DeviceDescriptor; links: Set<string>; helloTimer: ReturnType<typeof setTimeout>; alive: boolean; rateStart: number; rateCount: number; rateBytes: number }
interface Link { id: string; a: Client; b: Client; channel: Channel }
const MAX_CLIENTS = 64;
const MAX_LINKS = 128;
const MAX_BUFFERED = 512 * 1024;
export async function createRelayServer(options: RelayServerOptions): Promise<{ url: string; close(): Promise<void> }> {
  if (options.token.length < 32 || options.token.length > 4096 || !/^[\x21-\x7e]+$/.test(options.token)) throw new Error('DESKTOP_LINK_TOKEN must contain 32–4096 printable nonspace characters');
  const bindHost = options.host ?? '127.0.0.1';
  const bootstrap = options.bootstrap === undefined ? undefined : deviceDescriptorSchema.parse(options.bootstrap);
  if (bootstrap && bindHost !== '127.0.0.1') throw new Error('Desktop bootstrap requires binding to literal 127.0.0.1');
  const token = options.token;
  const expected = Buffer.from(`Bearer ${token}`);
  const clients = new Map<WebSocket, Client>();
  const devices = new Map<string, Client>();
  const links = new Map<string, Link>();
  const retired = new Map<string, { a: Client; b: Client; time: number }>();
  let closing = false;
  // Every accepted bootstrap request comes from this one literal loopback IP.
  // A shared rolling window also prevents new sockets bypassing the 10/sec bound.
  const bootstrapTimes: number[] = [];
  function headerCount(request: IncomingMessage, name: string): number {
    let count = 0;
    for (let index = 0; index < request.rawHeaders.length; index += 2) if (request.rawHeaders[index]!.toLowerCase() === name) count++;
    return count;
  }
  function localRequest(request: IncomingMessage): boolean {
    // Query the actual address only when a request arrives, after listen completed;
    // options.port may be zero and must never be used as the accepted Host port.
    const address = http.address();
    return !!address && typeof address !== 'string' && address.address === '127.0.0.1'
      && request.socket.localAddress === '127.0.0.1' && request.socket.remoteAddress === '127.0.0.1'
      && request.socket.localPort === address.port
      && headerCount(request, 'host') === 1 && request.headers.host === `127.0.0.1:${address.port}`
      && headerCount(request, 'origin') === 0
      && headerCount(request, 'sec-fetch-site') <= 1
      && (request.headers['sec-fetch-site'] === undefined || request.headers['sec-fetch-site'] === 'none');
  }
  function rejectHTTP(request: IncomingMessage, response: ServerResponse, status: number): void {
    response.writeHead(status, { Connection: 'close', 'Content-Length': '0', 'Cache-Control': 'no-store' });
    response.end();
    request.resume();
  }
  const http = createServer((request, response) => {
    if (bootstrap && request.url === '/desktop-link/bootstrap') {
      const now = Date.now();
      while (bootstrapTimes.length && now - bootstrapTimes[0]! >= 1000) bootstrapTimes.shift();
      if (bootstrapTimes.length >= 10) { rejectHTTP(request, response, 429); return; }
      bootstrapTimes.push(now);
      if (closing || request.method !== 'POST' || !localRequest(request)) { rejectHTTP(request, response, 403); return; }
      if (request.headers['transfer-encoding'] !== undefined || request.headers.expect !== undefined
        || (request.headers['content-length'] !== undefined && request.headers['content-length'] !== '0')) {
        rejectHTTP(request, response, 400); return;
      }
      let hasBody = false;
      request.on('data', () => { hasBody = true; });
      request.on('end', () => {
        if (hasBody || closing) { rejectHTTP(request, response, 400); return; }
        response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        response.end(JSON.stringify({ version: PROTOCOL_VERSION, device: bootstrap, token }));
      });
      return;
    }
    if (request.method === 'GET' && request.url === '/health') {
      response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end('{"ok":true}');
    } else { rejectHTTP(request, response, 404); }
  });
  http.headersTimeout = 5000;
  http.requestTimeout = 5000;
  http.maxConnections = MAX_CLIENTS + 16;
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PACKET_BYTES, perMessageDeflate: false });
  function safeSend(client: Client, message: unknown): boolean {
    if (client.socket.readyState !== WebSocket.OPEN) return false;
    const raw = JSON.stringify(message);
    if (Buffer.byteLength(raw) > MAX_PACKET_BYTES || client.socket.bufferedAmount + Buffer.byteLength(raw) > MAX_BUFFERED) { terminate(client); return false; }
    client.socket.send(raw, error => { if (error) terminate(client); });
    return true;
  }
  function broadcastDevices(): void {
    for (const client of devices.values()) safeSend(client, { type: 'devices', devices: [...devices.values()].filter(other => other !== client).map(other => other.device!) });
  }
  function dropLink(id: string): void {
    const link = links.get(id);
    if (!link) return;
    links.delete(id);
    const now = Date.now();
    for (const [key, old] of retired) if (now - old.time >= 15000) retired.delete(key);
    if (retired.size >= 256) retired.delete(retired.keys().next().value!);
    retired.set(id, { a: link.a, b: link.b, time: now });
    link.a.links.delete(id);
    link.b.links.delete(id);
    safeSend(link.a, { type: 'disconnected', connectionId: id });
    safeSend(link.b, { type: 'disconnected', connectionId: id });
    // Loss of either channel closes its paired channel; never leave control alive after media loss.
    for (const other of [...links.values()]) if ((other.a === link.a && other.b === link.b) || (other.a === link.b && other.b === link.a)) dropLink(other.id);
  }
  function terminate(client: Client): void {
    if (!clients.delete(client.socket)) return;
    clearTimeout(client.helloTimer);
    if (client.device && devices.get(client.device.id) === client) devices.delete(client.device.id);
    for (const id of [...client.links]) dropLink(id);
    client.socket.terminate();
    if (!closing) broadcastDevices();
  }
  function authorized(request: IncomingMessage): boolean {
    const header = request.headers.authorization;
    if (typeof header !== 'string') return false;
    const actual = Buffer.from(header);
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  }
  http.on('upgrade', (request, socket, head) => {
    if (closing || request.url !== '/desktop-link/v1' || !authorized(request) || clients.size >= MAX_CLIENTS || (bootstrap && !localRequest(request))) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    // Browser callers must use a local adapter, not send secrets via URL or cookies.
    if (headerCount(request, 'origin') !== 0) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    wss.handleUpgrade(request, socket, head, ws => wss.emit('connection', ws, request));
  });
  wss.on('connection', socket => {
    const client: Client = { socket, links: new Set(), helloTimer: setTimeout(() => terminate(client), 5000), alive: true, rateStart: Date.now(), rateCount: 0, rateBytes: 0 };
    client.helloTimer.unref?.();
    clients.set(socket, client);
    socket.on('error', () => terminate(client));
    socket.on('close', () => terminate(client));
    socket.on('pong', () => { client.alive = true; });
    socket.on('message', (raw, binary) => {
      try {
        if (binary) throw new Error('Binary relay packets are unsupported');
        const bytes = Array.isArray(raw) ? Buffer.concat(raw) : Buffer.from(raw as ArrayBuffer);
        const now = Date.now();
        if (now - client.rateStart >= 1000) { client.rateStart = now; client.rateCount = 0; client.rateBytes = 0; }
        if (++client.rateCount > 512 || (client.rateBytes += bytes.length) > 16 * 1024 * 1024) throw new Error('Relay rate limit');
        const message = relayClientMessageSchema.parse(parseBoundedJSON(bytes));
        if (message.type === 'hello') {
          if (client.device || devices.has(message.device.id)) throw new Error('Identity is already online');
          client.device = message.device;
          devices.set(message.device.id, client);
          clearTimeout(client.helloTimer);
          safeSend(client, { type: 'welcome', version: PROTOCOL_VERSION });
          broadcastDevices();
          return;
        }
        if (!client.device) throw new Error('Hello required');
        if (message.type === 'connect') {
          const peer = devices.get(message.peerId);
          if (!peer || peer === client) { safeSend(client, { type: 'error', code: 'PEER_UNAVAILABLE', peerId: message.peerId }); return; }
          const existing = [...links.values()].find(link => link.channel === message.channel && ((link.a === client && link.b === peer) || (link.b === client && link.a === peer)));
          if (existing) return; // Concurrent requests preserve the first initiator and its transcript.
          if (message.channel === 'media' && ![...links.values()].some(link => link.channel === 'control' && ((link.a === client && link.b === peer) || (link.b === client && link.a === peer)))) throw new Error('Control link required before media');
          if (links.size >= MAX_LINKS || client.links.size >= 16 || peer.links.size >= 16) { safeSend(client, { type: 'error', code: 'LINK_LIMIT', peerId: message.peerId }); return; }
          const link: Link = { id: randomUUID(), a: client, b: peer, channel: message.channel };
          links.set(link.id, link);
          client.links.add(link.id);
          peer.links.add(link.id);
          safeSend(client, { type: 'link', connectionId: link.id, peer: peer.device!, channel: message.channel, role: 'initiator' });
          safeSend(peer, { type: 'link', connectionId: link.id, peer: client.device, channel: message.channel, role: 'responder' });
          return;
        }
        const link = links.get(message.connectionId);
        if (!link) {
          const old = retired.get(message.connectionId);
          // A packet already queued before a disconnect must not tear down the
          // authenticated account connection. Third parties remain rejected.
          if (old && Date.now() - old.time < 15000 && (old.a === client || old.b === client)) return;
          throw new Error('Link is not bound to this socket');
        }
        if (link.a !== client && link.b !== client) throw new Error('Link is not bound to this socket');
        if (message.type === 'disconnect') { dropLink(link.id); return; }
        const target = link.a === client ? link.b : link.a;
        safeSend(target, { type: 'packet', connectionId: link.id, packet: message.packet });
      } catch { terminate(client); }
    });
  });
  const heartbeat = setInterval(() => {
    for (const client of clients.values()) {
      if (!client.alive) { terminate(client); continue; }
      client.alive = false;
      client.socket.ping();
    }
  }, 20000);
  heartbeat.unref?.();
  try {
    await new Promise<void>((resolve, reject) => {
      http.once('error', reject);
      http.listen(options.port ?? 0, bindHost, () => { http.off('error', reject); resolve(); });
    });
  } catch (error) { clearInterval(heartbeat); wss.close(); throw error; }
  const address = http.address();
  if (!address || typeof address === 'string') throw new Error('Relay address unavailable');
  const host = address.address.includes(':') ? `[${address.address}]` : address.address;
  let closePromise: Promise<void> | undefined;
  return {
    url: `ws://${host}:${address.port}/desktop-link/v1`,
    close() {
      if (closePromise) return closePromise;
      closing = true;
      clearInterval(heartbeat);
      for (const client of [...clients.values()]) terminate(client);
      retired.clear();
      closePromise = Promise.all([
        new Promise<void>(resolve => wss.close(() => resolve())),
        new Promise<void>((resolve, reject) => { http.close(error => error ? reject(error) : resolve()); http.closeAllConnections(); }),
      ]).then(() => { expected.fill(0); });
      return closePromise;
    },
  };
}
