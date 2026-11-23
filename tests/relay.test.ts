import { describe, it, expect, afterEach } from 'vitest';
import { WebSocket } from 'ws';
import { randomUUID } from 'node:crypto';
import { createRelayServer } from '../src/server/server.js';
import { RelayClient } from '../src/core/relay-client.js';
import { generateKeyPair } from '../src/vendor/remote-crypto/index.js';
import { MAX_PACKET_BYTES, type ControlMessage, type DeviceDescriptor } from '../src/core/protocol.js';
import type { DeviceIdentity } from '../src/core/identity.js';
const TOKEN = 'integration-only-token-never-a-default-123456789';
const closers: (() => Promise<unknown>)[] = [];
afterEach(async () => { for (const close of closers.splice(0).reverse()) await close(); });
function identity(id: string = randomUUID()): DeviceIdentity { return { id, name: id, ...generateKeyPair() }; }
function descriptor(value: DeviceIdentity): DeviceDescriptor { return { id: value.id, name: value.name, publicKey: value.publicKey }; }
async function server() { const relay = await createRelayServer({ token: TOKEN, port: 0 }); closers.push(relay.close); return relay; }
function client(url: string, device: DeviceIdentity, pins: DeviceDescriptor[], token = TOKEN) {
  const messages: ControlMessage[] = [], errors: Error[] = [], disconnects: (string | undefined)[] = [], channels: string[] = [];
  const link = new RelayClient({ url, token, identity: device, trustedPeers: () => pins, onDevices: () => {}, onPeer: (_peer, channel) => channels.push(channel), onMessage: (_peer, message) => messages.push(message), onDisconnect: peer => disconnects.push(peer), onError: error => errors.push(error) });
  closers.push(() => link.close()); return { link, messages, errors, disconnects, channels };
}
async function rawClient(url: string, device: DeviceIdentity, auth = TOKEN) {
  const socket = new WebSocket(url, { headers: { Authorization: `Bearer ${auth}` } });
  closers.push(() => new Promise<void>(resolve => { if (socket.readyState === WebSocket.CLOSED) return resolve(); socket.once('close', () => resolve()); socket.terminate(); }));
  const messages: any[] = [];
  socket.on('message', raw => messages.push(JSON.parse(raw.toString())));
  await new Promise<void>((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject); });
  socket.send(JSON.stringify({ type: 'hello', version: 1, device: descriptor(device) }));
  await expect.poll(() => messages.some(message => message.type === 'welcome')).toBe(true);
  return { socket, messages };
}
function jpegFrame(): ControlMessage {
  const bytes = Buffer.alloc(240000, 10); bytes[0] = 255; bytes[1] = 216; bytes[bytes.length - 2] = 255; bytes[bytes.length - 1] = 217;
  return { type: 'frame', sessionId: 'session', sequence: 7, width: 1280, height: 720, mime: 'image/jpeg', base64: bytes.toString('base64') };
}
describe('real loopback WebSocket Relay integration (no capture)', () => {
  it('authenticates, discovers without trust, establishes two pinned Noise links and sends bidirectional messages/JPEG fragments', async () => {
    const relay = await server(); const a = identity('alice'), b = identity('bob');
    const alice = client(relay.url, a, [descriptor(b)]), bob = client(relay.url, b, [descriptor(a)]);
    await Promise.all([alice.link.connect(), bob.link.connect()]);
    await expect.poll(() => alice.link.devices.length).toBe(1);
    await alice.link.requestPeer(b.id);
    await expect.poll(() => bob.channels.length).toBe(2);
    expect(alice.channels).toEqual(['control','media']); expect(bob.channels).toEqual(['control','media']);
    await alice.link.send(b.id, { type: 'request', requestId: 'local-review-required', mode: 'control' });
    await expect.poll(() => bob.messages.length).toBe(1);
    expect(bob.messages[0]?.type).toBe('request'); // Trust/token did not produce any grant.
    await bob.link.send(a.id, jpegFrame());
    await expect.poll(() => alice.messages.length).toBe(1); expect(alice.messages[0]).toEqual(jpegFrame());
    await Promise.all(Array.from({ length: 20 }, (_, index) => alice.link.send(b.id, { type: 'heartbeat', sessionId: `s${index}` })));
    await expect.poll(() => bob.messages.length).toBe(21);
    expect(alice.errors).toEqual([]); expect(bob.errors).toEqual([]);
    await alice.link.disconnectPeer(b.id);
    await expect.poll(() => bob.disconnects.includes(a.id)).toBe(true);
    await expect(alice.link.send(b.id, { type: 'heartbeat', sessionId: 'stale' })).rejects.toThrow(/ready/);
  });
  it('rejects invalid credentials, public plaintext WS and token URL leakage; exposes health only', async () => {
    const relay = await server(); const unauthorized = client(relay.url, identity(), [], 'incorrect-token-at-least-32-characters');
    await expect(unauthorized.link.connect()).rejects.toThrow();
    expect(() => client('ws://example.com/desktop-link/v1', identity(), [])).toThrow(/WSS/);
    expect(() => client(relay.url + '?token=secret', identity(), [])).toThrow(/credentials/);
    const health = await fetch(relay.url.replace('ws://', 'http://').replace('/desktop-link/v1', '/health'));
    expect(health.status).toBe(200); expect(await health.json()).toEqual({ ok: true });
    const other = await fetch(relay.url.replace('ws://', 'http://')); expect(other.status).toBe(404);
    await expect(createRelayServer({ token: 'short' })).rejects.toThrow(/TOKEN/);
  });
  it('never silently trusts discovery and requires both peers to pin', async () => {
    const relay = await server(); const a = identity('a'), b = identity('b');
    const alicePins: DeviceDescriptor[] = [], bobPins: DeviceDescriptor[] = [];
    const alice = client(relay.url, a, alicePins), bob = client(relay.url, b, bobPins);
    await Promise.all([alice.link.connect(), bob.link.connect()]); await expect.poll(() => alice.link.devices.length).toBe(1);
    await expect(alice.link.requestPeer(b.id)).rejects.toThrow(/explicitly pinned/);
    alicePins.push(descriptor(b));
    await expect(alice.link.requestPeer(b.id)).rejects.toThrow(/disconnected|pinned/);
    expect(alice.channels).toEqual([]); expect(bob.channels).toEqual([]);
    bobPins.push(descriptor(a));
    await alice.link.requestPeer(b.id);
    await alice.link.send(b.id, { type: 'request', requestId: 'r', mode: 'view' });
    await expect.poll(() => bob.messages.length).toBe(1);
    bobPins.length = 0;
    await alice.link.send(b.id, { type: 'input', sessionId: 's', event: { type: 'heartbeat' } });
    await expect.poll(() => alice.disconnects.includes(b.id)).toBe(true);
    expect(bob.messages.length).toBe(1);
  });
  it('rejects changed-key online identity and source impersonation', async () => {
    const relay = await server(); const a = identity('alice'), b = identity('bob');
    const alice = await rawClient(relay.url, a); const bob = await rawClient(relay.url, b);
    const duplicate = new WebSocket(relay.url, { headers: { Authorization: `Bearer ${TOKEN}` } });
    closers.push(() => { duplicate.terminate(); return Promise.resolve(); });
    await new Promise<void>(resolve => duplicate.once('open', resolve));
    duplicate.send(JSON.stringify({ type: 'hello', version: 1, device: descriptor(identity(a.id)) }));
    await expect.poll(() => duplicate.readyState).toBe(WebSocket.CLOSED);
    alice.socket.send(JSON.stringify({ type: 'connect', peerId: b.id, channel: 'control', sender: b.id }));
    await expect.poll(() => alice.socket.readyState).toBe(WebSocket.CLOSED);
    expect(bob.messages.some(message => message.type === 'link')).toBe(false);
  });
  it('binds packet routing to socket and rejects third-party injection into a real link', async () => {
    const relay = await server(); const a = await rawClient(relay.url, identity('a')), b = await rawClient(relay.url, identity('b')), c = await rawClient(relay.url, identity('c'));
    a.socket.send(JSON.stringify({ type: 'connect', peerId: 'b', channel: 'control' }));
    await expect.poll(() => a.messages.some(message => message.type === 'link')).toBe(true);
    const id = a.messages.find(message => message.type === 'link').connectionId;
    c.socket.send(JSON.stringify({ type: 'packet', connectionId: id, packet: { kind: 'handshake', data: 'AAAA' } }));
    await expect.poll(() => c.socket.readyState).toBe(WebSocket.CLOSED);
    expect(b.messages.some(message => message.type === 'packet')).toBe(false);
    expect(a.socket.readyState).toBe(WebSocket.OPEN);
    a.socket.send(JSON.stringify({ type: 'packet', connectionId: id, packet: { kind: 'handshake', data: 'AAAA' } }));
    await expect.poll(() => b.messages.some(message => message.type === 'packet')).toBe(true);
    expect(b.messages.find(message => message.type === 'packet')).toEqual({ type: 'packet', connectionId: id, packet: { kind: 'handshake', data: 'AAAA' } });
  });
  it('rejects early media links, plaintext packets, oversized packets and cleans up paired channels', async () => {
    const relay = await server(); const a = await rawClient(relay.url, identity('a')); await rawClient(relay.url, identity('b'));
    a.socket.send(JSON.stringify({ type: 'connect', peerId: 'b', channel: 'media' }));
    await expect.poll(() => a.socket.readyState).toBe(WebSocket.CLOSED);
    const oversized = await rawClient(relay.url, identity('oversized'));
    oversized.socket.send(' '.repeat(MAX_PACKET_BYTES + 1));
    await expect.poll(() => oversized.socket.readyState).toBe(WebSocket.CLOSED);
    const plaintext = await rawClient(relay.url, identity('plaintext'));
    plaintext.socket.send(JSON.stringify({ type: 'packet', connectionId: 'unknown', packet: { kind: 'data', data: 'AAAA', input: { type: 'key' } } }));
    await expect.poll(() => plaintext.socket.readyState).toBe(WebSocket.CLOSED);
  });
  it('survives concurrent requests and repeated dual-channel establish/disconnect races', async () => {
    const relay = await server(); const a = identity('race-a'), b = identity('race-b');
    const alice = client(relay.url, a, [descriptor(b)]), bob = client(relay.url, b, [descriptor(a)]);
    await Promise.all([alice.link.connect(), bob.link.connect()]); await expect.poll(() => alice.link.devices.length).toBe(1);
    await expect.poll(() => bob.link.devices.length).toBe(1);
    for (let round = 0; round < 10; round++) {
      await Promise.all([alice.link.requestPeer(b.id), bob.link.requestPeer(a.id)]);
      await alice.link.send(b.id, { type: 'heartbeat', sessionId: `round-${round}` });
      await expect.poll(() => bob.messages.length).toBe(round + 1);
      await alice.link.disconnectPeer(b.id);
      await expect.poll(() => bob.disconnects.filter(peer => peer === a.id).length).toBe(round + 1);
    }
    expect(alice.errors).toEqual([]); expect(bob.errors).toEqual([]);
  });
  it('stops both channels on transport loss and performs explicit fresh reconnection with no input replay', async () => {
    const relay = await server(); const a = identity('a'), b = identity('b');
    const alice = client(relay.url, a, [descriptor(b)]), bob = client(relay.url, b, [descriptor(a)]);
    await Promise.all([alice.link.connect(), bob.link.connect()]); await expect.poll(() => alice.link.devices.length).toBe(1); await alice.link.requestPeer(b.id);
    await bob.link.close(); await expect.poll(() => alice.disconnects.includes(b.id)).toBe(true);
    await expect(alice.link.send(b.id, { type: 'input', sessionId: 'old', event: { type: 'key', code: 'KeyA', down: true } })).rejects.toThrow();
    const freshBob = client(relay.url, b, [descriptor(a)]); await freshBob.link.connect(); await expect.poll(() => alice.link.devices.length).toBe(1); await alice.link.requestPeer(b.id);
    expect(freshBob.messages).toEqual([]); await alice.link.send(b.id, { type: 'request', requestId: 'fresh', mode: 'view' }); await expect.poll(() => freshBob.messages.length).toBe(1);
    await relay.close(); await expect.poll(() => alice.disconnects.includes(undefined)).toBe(true);
  });
});
