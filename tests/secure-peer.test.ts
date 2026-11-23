import { describe, it, expect, afterEach, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { SecurePeer } from '../src/core/secure-peer.js';
import { generateKeyPair, NoiseIkSession, toBase64Url } from '../src/vendor/remote-crypto/index.js';
import { MAX_FRAME_BYTES, MAX_PACKET_BYTES, type ControlMessage, type Channel } from '../src/core/protocol.js';
import type { DeviceIdentity } from '../src/core/identity.js';
const peers: SecurePeer[] = [];
afterEach(() => { vi.useRealTimers(); peers.splice(0).forEach(peer => peer.close()); });
function identity(id: string): DeviceIdentity { return { id, name: id, ...generateKeyPair() }; }
function pair(channel: Channel = 'control', patch: { responderKey?: string; responderChannel?: Channel } = {}) {
  const a = identity('client'), b = identity('host');
  const id = randomUUID();
  const messages: ControlMessage[] = [], errors: Error[] = [], wire: unknown[] = [];
  let left!: SecurePeer, right!: SecurePeer;
  left = new SecurePeer({ identity: a, peer: { id: b.id, name: b.name, publicKey: b.publicKey }, connectionId: id, role: 'initiator', channel,
    send: async packet => { wire.push(packet); queueMicrotask(() => { void right.receive(packet).catch(() => {}); }); }, onMessage: message => messages.push(message), onError: error => errors.push(error) });
  right = new SecurePeer({ identity: b, peer: { id: a.id, name: a.name, publicKey: patch.responderKey ?? a.publicKey }, connectionId: id, role: 'responder', channel: patch.responderChannel ?? channel,
    send: async packet => { wire.push(packet); queueMicrotask(() => { void left.receive(packet).catch(() => {}); }); }, onMessage: message => messages.push(message), onError: error => errors.push(error) });
  peers.push(left, right);
  return { left, right, messages, errors, wire, start: () => Promise.all([right.start(), left.start()]) };
}
function frame(size = 100000): ControlMessage {
  const jpeg = Buffer.alloc(size, 42); jpeg[0] = 255; jpeg[1] = 216; jpeg[size-2] = 255; jpeg[size-1] = 217;
  return { type: 'frame', sessionId: 's', sequence: 0, width: 1280, height: 720, mime: 'image/jpeg', base64: jpeg.toString('base64') };
}
describe('Noise pinned, domain-separated control/media sessions', () => {
  it('encrypts both directions and serializes concurrent Noise counters', async () => {
    const p = pair(); await p.start();
    expect(p.left.ready && p.right.ready).toBe(true);
    await Promise.all(Array.from({ length: 20 }, (_, index) => p.left.send({ type: 'heartbeat', sessionId: `s${index}` })));
    await p.right.send({ type: 'request', requestId: 'fresh-request', mode: 'control' });
    await expect.poll(() => p.messages.length).toBe(21);
    expect(p.messages.filter(message => message.type === 'heartbeat').map(message => message.sessionId)).toEqual(Array.from({ length: 20 }, (_, index) => `s${index}`));
    expect(JSON.stringify(p.wire)).not.toContain('fresh-request');
    expect(p.errors).toEqual([]);
  });
  it('fragments a maximum 2MiB decoded JPEG into bounded encrypted packets', async () => {
    const p = pair('media'); await p.start();
    const message = frame(MAX_FRAME_BYTES);
    await p.left.send(message);
    await expect.poll(() => p.messages.length).toBe(1);
    expect(p.messages[0]).toEqual(message);
    expect(p.wire.length).toBeGreaterThan(50);
    expect(p.wire.every(packet => Buffer.byteLength(JSON.stringify(packet)) <= MAX_PACKET_BYTES)).toBe(true);
    expect(p.errors).toEqual([]);
  });
  it('rejects wrong-channel business messages rather than leaking plaintext', async () => {
    const control = pair(), media = pair('media'); await Promise.all([control.start(), media.start()]);
    await expect(control.left.send(frame())).rejects.toThrow(/channel/);
    await expect(media.left.send({ type: 'request', requestId: 'r', mode: 'view' })).rejects.toThrow(/channel/);
    expect(control.wire.length).toBe(2); expect(media.wire.length).toBe(2);
  });
  it('fails closed on an unpinned initiator static key and on mismatched channel prologue', async () => {
    vi.useFakeTimers();
    for (const patch of [{ responderKey: generateKeyPair().publicKey }, { responderChannel: 'media' as const }]) {
      const p = pair('control', patch);
      const result = p.start().then(() => false, () => true);
      await vi.advanceTimersByTimeAsync(10001);
      expect(await result).toBe(true);
      expect(p.left.ready || p.right.ready).toBe(false);
      expect(p.errors.length).toBeGreaterThan(0);
    }
  });
  it('rejects ciphertext replay and then never delivers further inputs', async () => {
    const p = pair(); await p.start();
    await p.left.send({ type: 'input', sessionId: 's', event: { type: 'key', code: 'KeyA', down: true } });
    await expect.poll(() => p.messages.length).toBe(1);
    const packet = p.wire.find(value => (value as { kind: string }).kind === 'data');
    await expect(p.right.receive(packet)).rejects.toThrow();
    expect(p.right.ready).toBe(false);
    expect(p.messages.length).toBe(1);
  });
  it('rejects strict packet violations and bounded queue overflow', async () => {
    const p = pair(); await p.start();
    await expect(p.right.receive({ kind: 'data', data: 'AAAA', plaintext: 'input' })).rejects.toThrow();
    expect(p.right.ready).toBe(false);
    const a = identity('a'), b = identity('b');
    const blocked = new SecurePeer({ identity: a, peer: { id: b.id, name: b.name, publicKey: b.publicKey }, connectionId: 'blocked', role: 'responder', channel: 'control', send: async () => {}, onMessage: () => {}, onError: () => {} });
    peers.push(blocked); void blocked.start().catch(() => {});
    const sends = Array.from({ length: 65 }, () => blocked.send({ type: 'heartbeat', sessionId: 's' }));
    const last = sends.pop()!; await expect(last).rejects.toThrow(/queue/);
    blocked.close(); await Promise.allSettled(sends);
  });
  it('bounds stalled transport sends and cancels active send timers on close', async () => {
    vi.useFakeTimers();
    const a = identity('a'), b = identity('b'); const errors: Error[] = [];
    const stalled = new SecurePeer({ identity: a, peer: { id: b.id, name: b.name, publicKey: b.publicKey }, connectionId: 'stalled', role: 'initiator', channel: 'control', send: () => new Promise<void>(() => {}), onMessage: () => {}, onError: error => errors.push(error) });
    peers.push(stalled);
    const result = stalled.start().then(() => false, () => true);
    await vi.advanceTimersByTimeAsync(5001);
    expect(await result).toBe(true); expect(stalled.ready).toBe(false); expect(errors[0]?.message).toMatch(/send timed out/);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('bounds partial-fragment lifetime and closes on incomplete assembly', async () => {
    vi.useFakeTimers();
    const a = identity('client'), b = identity('host');
    const connectionId = 'partial'; const errors: Error[] = [];
    const prologue = new TextEncoder().encode(`DSH-DESKTOP-LINK/v1\0connection=${connectionId}\0host=${b.id}\0client=${a.id}\0channel=media`);
    const raw = new NoiseIkSession({ role: 'initiator', localPrivateKey: a.privateKey, localPublicKey: a.publicKey, remotePublicKey: b.publicKey, prologue });
    const receiver = new SecurePeer({ identity: b, peer: { id: a.id, name: a.name, publicKey: a.publicKey }, connectionId, role: 'responder', channel: 'media', send: async packet => { raw.readHandshake(Buffer.from((packet as { data: string }).data, 'base64url')); }, onMessage: () => { throw new Error('Incomplete message delivered'); }, onError: error => errors.push(error) });
    peers.push(receiver); const started = receiver.start();
    await receiver.receive({ kind: 'handshake', data: toBase64Url(raw.writeHandshake()) }); await started;
    const plaintext = Buffer.alloc(48 * 1024); plaintext[0] = 1; plaintext.writeUInt16BE(0,17); plaintext.writeUInt16BE(2,19); plaintext.writeUInt32BE(60000,21);
    await receiver.receive({ kind: 'data', data: toBase64Url(raw.encrypt(plaintext)) });
    await vi.advanceTimersByTimeAsync(5001);
    expect(receiver.ready).toBe(false); expect(errors[0]?.message).toMatch(/assembly/);
    raw.destroy();
  });
});
