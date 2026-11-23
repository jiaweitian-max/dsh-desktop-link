// Derived from ds-harness-remote v0.6.5 commit eef232d2c43b0c9d04998a18db98cbc9e673e488.
// Copyright (c) 2026 DSH Remote contributors. MIT; see THIRD_PARTY_NOTICES.md.
// Adaptation: isolated protocol prologue, no optional cipher accelerator.
import { NqHandshake, chachaPoly, noiseIk, sha256H, type TransportState } from '@lukeburns/clatterjs'
import { randomBytes } from '@noble/ciphers/webcrypto'
import { fromBase64Url } from './index.js'
export const NOISE_IK_PROTOCOL = 'Noise_IK_25519_ChaChaPoly_SHA256' as const
export interface NoiseIkSessionOptions {
  role: 'initiator' | 'responder'; localPrivateKey: string; localPublicKey: string;
  remotePublicKey: string; prologue: Uint8Array; random?: (length: number) => Uint8Array
}
export class NoiseIkSession {
  private handshake?: NqHandshake
  private readonly expectedRemoteStatic: Uint8Array
  private transport?: TransportState
  private destroyed = false
  constructor(options: NoiseIkSessionOptions) {
    const localPrivate = requireKey(options.localPrivateKey, 'local private key')
    const localPublic = requireKey(options.localPublicKey, 'local public key')
    this.expectedRemoteStatic = requireKey(options.remotePublicKey, 'remote public key')
    const initiator = options.role === 'initiator'
    this.handshake = new NqHandshake(noiseIk(), {
      prologue: Uint8Array.from(options.prologue), initiator,
      s: { secretKey: localPrivate, publicKey: localPublic },
      ...(initiator ? { rs: Uint8Array.from(this.expectedRemoteStatic) } : {}),
      cipher: chachaPoly, hash: sha256H, rng: options.random ?? randomBytes,
    })
    if (this.handshake.getName() !== NOISE_IK_PROTOCOL) throw new NoiseSessionError('NOISE_SUITE_MISMATCH', 'Unexpected Noise cipher suite')
  }
  get protocol(): typeof NOISE_IK_PROTOCOL { return NOISE_IK_PROTOCOL }
  get complete(): boolean { return this.transport !== undefined }
  get canWriteHandshake(): boolean { this.assertLive(); return !this.complete && this.handshake!.isWriteTurn() }
  writeHandshake(payload = new Uint8Array()): Uint8Array {
    this.assertHandshake(false)
    const output = new Uint8Array(payload.byteLength + this.handshake!.getNextMessageOverhead())
    const length = this.handshake!.writeMessage(payload, output)
    this.finishIfReady(); return output.slice(0, length)
  }
  readHandshake(message: Uint8Array): Uint8Array {
    this.assertHandshake(true)
    const output = new Uint8Array(message.byteLength)
    const length = this.handshake!.readMessage(message, output)
    this.verifyRemoteStatic(); this.finishIfReady(); return output.slice(0, length)
  }
  encrypt(plaintext: Uint8Array): Uint8Array {
    this.assertLive()
    if (!this.transport) throw new NoiseSessionError('NOISE_NOT_READY', 'Noise handshake incomplete')
    if (plaintext.byteLength > 65519) throw new NoiseSessionError('MESSAGE_TOO_LARGE', 'Noise message too large')
    return this.transport.sendVec(plaintext)
  }
  decrypt(ciphertext: Uint8Array): Uint8Array {
    this.assertLive()
    if (!this.transport) throw new NoiseSessionError('NOISE_NOT_READY', 'Noise handshake incomplete')
    if (ciphertext.byteLength > 65535) throw new NoiseSessionError('MESSAGE_TOO_LARGE', 'Noise message too large')
    return this.transport.receiveVec(ciphertext)
  }
  sendingCounter(): bigint { return this.transport?.sendingNonce() ?? 0n }
  receivingCounter(): bigint { return this.transport?.receivingNonce() ?? 0n }
  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true; this.expectedRemoteStatic.fill(0); this.transport = undefined; this.handshake = undefined
  }
  private finishIfReady(): void {
    if (!this.handshake!.isFinished()) return
    this.verifyRemoteStatic(); this.transport = this.handshake!.finalize()
  }
  private verifyRemoteStatic(): void {
    const actual = this.handshake!.getRemoteStatic()
    if (!actual || !constantTimeEqual(actual, this.expectedRemoteStatic)) {
      this.destroy(); throw new NoiseSessionError('PEER_IDENTITY_MISMATCH', 'Noise peer key does not match local trust')
    }
  }
  private assertHandshake(reading: boolean): void {
    this.assertLive()
    if (this.complete) throw new NoiseSessionError('NOISE_ALREADY_READY', 'Handshake already complete')
    if (this.handshake!.isWriteTurn() === reading) throw new NoiseSessionError('NOISE_HANDSHAKE_ORDER', 'Handshake out of order')
  }
  private assertLive(): void { if (this.destroyed) throw new NoiseSessionError('NOISE_DESTROYED', 'Noise session closed') }
}
export class NoiseSessionError extends Error { constructor(readonly code: string, message: string) { super(message) } }
export function createNoisePrologue(connectionId: string, hostDeviceId: string, clientDeviceId: string, channel: 'control' | 'media' = 'control'): Uint8Array {
  for (const [name,value] of Object.entries({ connectionId,hostDeviceId,clientDeviceId,channel })) {
    if (!value || value.includes('\0')) throw new TypeError(`${name} is unsafe for Noise prologue`)
  }
  return new TextEncoder().encode(`DSH-DESKTOP-LINK\0v=1\0connection=${connectionId}\0host=${hostDeviceId}\0client=${clientDeviceId}\0channel=${channel}`)
}
function requireKey(value: string,label: string): Uint8Array {
  const key = fromBase64Url(value)
  if (key.byteLength !== 32) throw new NoiseSessionError('INVALID_KEY', `${label} must be a 32-byte X25519 key`)
  return Uint8Array.from(key)
}
function constantTimeEqual(left: Uint8Array,right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false
  let different = 0
  for (let i = 0; i < left.byteLength; i++) different |= left[i]! ^ right[i]!
  return different === 0
}
