import { describe, it, expect } from 'vitest';
import { MAX_FRAME_BYTES, MAX_PACKET_BYTES, validateInputEvent, validateControlMessage, parseBoundedJSON, deviceDescriptorSchema } from '../src/core/protocol.js';
import { generateKeyPair } from '../src/vendor/remote-crypto/index.js';

describe('strict Desktop Link protocol', () => {
  it('accepts only normalized pointer events and a fixed key allowlist', () => {
    expect(validateInputEvent({ type: 'move', x: 0, y: 1 })).toEqual({ type: 'move', x: 0, y: 1 });
    expect(validateInputEvent({ type: 'key', code: 'MetaLeft', down: false }).type).toBe('key');
    expect(validateInputEvent({ type: 'heartbeat' }).type).toBe('heartbeat');
    for (const event of [
      { type: 'move', x: -0.1, y: 0 }, { type: 'move', x: NaN, y: 0 }, { type: 'move', x: Infinity, y: 0 },
      { type: 'key', code: 'exec', down: true }, { type: 'key', code: 'KeyA', down: true, script: 'evil' },
      { type: 'button', button: 'middle', down: true, x: 0, y: 0 }, { type: 'scroll', dx: 10001, dy: 0, x: 0, y: 0 },
    ]) expect(() => validateInputEvent(event)).toThrow();
  });
  it('rejects extra properties at every business-message nesting boundary', () => {
    for (const message of [
      { type: 'request', requestId: 'r', mode: 'view', token: 'secret' },
      { type: 'input', sessionId: 's', event: { type: 'heartbeat', command: 'shell' } },
      { type: 'grant', requestId: 'r', sessionId: 's', mode: 'control', source: { id: 'display', name: 'D', width: 10, height: 10, path: '/tmp' } },
      { type: 'stop', sessionId: '../s', reason: 'stop' },
      { type: 'deny', requestId: 'r', reason: 'x'.repeat(513) },
    ]) expect(() => validateControlMessage(message)).toThrow();
  });
  it('enforces canonical JPEG base64, dimensions and decoded limits', () => {
    const frame = { type: 'frame', sessionId: 's', sequence: 0, width: 1280, height: 720, mime: 'image/jpeg', base64: Buffer.from([255,216,255,217]).toString('base64') };
    expect(validateControlMessage(frame).type).toBe('frame');
    for (const patch of [{ base64: 'AAAA' }, { base64: frame.base64 + '\n' }, { width: 1921 }, { sequence: -1 }, { mime: 'image/png' }]) expect(() => validateControlMessage({ ...frame, ...patch })).toThrow();
    const large = Buffer.alloc(MAX_FRAME_BYTES + 1); large[0] = 255; large[1] = 216; large[large.length-2] = 255; large[large.length-1] = 217;
    expect(() => validateControlMessage({ ...frame, base64: large.toString('base64') })).toThrow();
  });
  it('bounds raw wire JSON before parse and canonical keys', () => {
    expect(() => parseBoundedJSON(' '.repeat(MAX_PACKET_BYTES + 1))).toThrow(/limit/);
    const peer = { id: 'p', name: 'Peer', publicKey: generateKeyPair().publicKey };
    expect(deviceDescriptorSchema.parse(peer)).toEqual(peer);
    expect(() => deviceDescriptorSchema.parse({ ...peer, publicKey: peer.publicKey + '=' })).toThrow();
  });
});
