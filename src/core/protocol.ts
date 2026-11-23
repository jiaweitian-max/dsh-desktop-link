import { z } from 'zod';

export const PROTOCOL_VERSION = 1 as const;
export const MAX_FRAME_BYTES = 2 * 1024 * 1024;
export const MAX_FRAME_JSON_BYTES = 4 * 1024 * 1024;
export const MAX_CONTROL_BYTES = 32 * 1024;
export const MAX_PACKET_BYTES = 96 * 1024;
export const MAX_PLAINTEXT_BYTES = 48 * 1024;
export const idSchema = z.string().min(1).max(128).regex(/^[A-Za-z0-9_.:-]+$/);
export const publicKeySchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/).refine(value => Buffer.from(value, 'base64url').toString('base64url') === value, 'Noncanonical key');
export const deviceDescriptorSchema = z.object({ id: idSchema, name: z.string().min(1).max(128), publicKey: publicKeySchema }).strict();
export type DeviceDescriptor = z.infer<typeof deviceDescriptorSchema>;
const coordinates = { x: z.number().finite().min(0).max(1), y: z.number().finite().min(0).max(1) };
export const KEY_CODES = [
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(c => `Key${c}`),
  ...'0123456789'.split('').map(c => `Digit${c}`),
  ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`),
  'ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Enter','Escape','Tab','Space','Backspace','Delete',
  'Home','End','PageUp','PageDown','Insert','CapsLock','ShiftLeft','ShiftRight','ControlLeft','ControlRight',
  'AltLeft','AltRight','MetaLeft','MetaRight','Minus','Equal','BracketLeft','BracketRight','Backslash',
  'Semicolon','Quote','Backquote','Comma','Period','Slash',
] as const;
export const inputEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('move'), ...coordinates }).strict(),
  z.object({ type: z.literal('button'), button: z.enum(['left','right']), down: z.boolean(), ...coordinates }).strict(),
  z.object({ type: z.literal('scroll'), dx: z.number().finite().min(-10000).max(10000), dy: z.number().finite().min(-10000).max(10000), ...coordinates }).strict(),
  z.object({ type: z.literal('key'), code: z.string().refine(code => (KEY_CODES as readonly string[]).includes(code), 'Unsupported key code'), down: z.boolean() }).strict(),
  z.object({ type: z.literal('heartbeat') }).strict(),
]);
export type InputEvent = z.infer<typeof inputEventSchema>;
export const sourceSchema = z.object({ id: idSchema, name: z.string().min(1).max(128), width: z.number().int().min(1).max(16384), height: z.number().int().min(1).max(16384) }).strict();
const reason = z.string().min(1).max(512);
const mode = z.enum(['view','control']);
const base64Frame = z.string().max(Math.ceil(MAX_FRAME_BYTES / 3) * 4).refine(value => {
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) return false;
  const bytes = Buffer.from(value, 'base64');
  return bytes.length >= 4 && bytes.length <= MAX_FRAME_BYTES && bytes.toString('base64') === value && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9;
}, 'Expected bounded canonical JPEG base64');
export const controlMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('request'), requestId: idSchema, mode }).strict(),
  z.object({ type: z.literal('grant'), requestId: idSchema, sessionId: idSchema, mode, source: sourceSchema }).strict(),
  z.object({ type: z.literal('deny'), requestId: idSchema, reason }).strict(),
  z.object({ type: z.literal('stop'), sessionId: idSchema, reason }).strict(),
  z.object({ type: z.literal('input'), sessionId: idSchema, event: inputEventSchema }).strict(),
  z.object({ type: z.literal('heartbeat'), sessionId: idSchema }).strict(),
  z.object({ type: z.literal('frame'), sessionId: idSchema, sequence: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER), width: z.number().int().min(1).max(1920), height: z.number().int().min(1).max(1920), mime: z.literal('image/jpeg'), base64: base64Frame }).strict(),
]);
export type ControlMessage = z.infer<typeof controlMessageSchema>;
export function validateInputEvent(value: unknown): InputEvent { return inputEventSchema.parse(value); }
export function validateControlMessage(value: unknown): ControlMessage {
  const result = controlMessageSchema.parse(value);
  if (Buffer.byteLength(JSON.stringify(result)) > (result.type === 'frame' ? MAX_FRAME_JSON_BYTES : MAX_CONTROL_BYTES)) throw new Error('Message exceeds byte limit');
  return result;
}
export const channelSchema = z.enum(['control','media']);
export type Channel = z.infer<typeof channelSchema>;
const encoded = z.string().min(1).max(90 * 1024).regex(/^[A-Za-z0-9_-]+$/);
export const securePacketSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('handshake'), data: encoded.max(1024) }).strict(),
  z.object({ kind: z.literal('data'), data: encoded }).strict(),
]);
export type SecurePacket = z.infer<typeof securePacketSchema>;
export const relayClientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), version: z.literal(PROTOCOL_VERSION), device: deviceDescriptorSchema }).strict(),
  z.object({ type: z.literal('connect'), peerId: idSchema, channel: channelSchema }).strict(),
  z.object({ type: z.literal('packet'), connectionId: idSchema, packet: securePacketSchema }).strict(),
  z.object({ type: z.literal('disconnect'), connectionId: idSchema }).strict(),
]);
export const relayServerMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('welcome'), version: z.literal(PROTOCOL_VERSION) }).strict(),
  z.object({ type: z.literal('devices'), devices: z.array(deviceDescriptorSchema).max(64) }).strict(),
  z.object({ type: z.literal('link'), connectionId: idSchema, peer: deviceDescriptorSchema, channel: channelSchema, role: z.enum(['initiator','responder']) }).strict(),
  z.object({ type: z.literal('packet'), connectionId: idSchema, packet: securePacketSchema }).strict(),
  z.object({ type: z.literal('disconnected'), connectionId: idSchema }).strict(),
  z.object({ type: z.literal('error'), code: z.string().min(1).max(64), peerId: idSchema.optional() }).strict(),
]);
export function parseBoundedJSON(raw: string | Buffer, maxBytes = MAX_PACKET_BYTES): unknown {
  if (Buffer.byteLength(raw) > maxBytes) throw new Error('Packet exceeds byte limit');
  return JSON.parse(raw.toString());
}
