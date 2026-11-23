// Derived from ds-harness-remote v0.6.5, commit eef232d2c43b0c9d04998a18db98cbc9e673e488.
// Copyright (c) 2026 DSH Remote contributors. MIT; see THIRD_PARTY_NOTICES.md.
// Narrow identity/encoding exports retained; unused legacy frame encryption omitted.
import { x25519 } from '@noble/curves/ed25519'
import { sha256 } from '@noble/hashes/sha256'
export interface KeyPair { publicKey: string; privateKey: string }
export function generateKeyPair(privateKeyBytes?: Uint8Array): KeyPair {
  const privateKey = privateKeyBytes ?? x25519.utils.randomPrivateKey()
  if (privateKey.byteLength !== 32) throw new Error('X25519 private keys must be 32 bytes')
  return { privateKey: toBase64Url(privateKey), publicKey: toBase64Url(x25519.getPublicKey(privateKey)) }
}
export function toBase64Url(bytes: Uint8Array): string { return Buffer.from(bytes).toString('base64url') }
export function fromBase64Url(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value) || value.length % 4 === 1) throw new Error('Invalid base64url')
  const bytes = Buffer.from(value, 'base64url')
  if (bytes.toString('base64url') !== value) throw new Error('Noncanonical base64url')
  return Uint8Array.from(bytes)
}
export function identityFingerprint(publicKey: string): string {
  return Buffer.from(sha256(fromBase64Url(publicKey))).toString('hex').toUpperCase()
}
export { NOISE_IK_PROTOCOL, NoiseIkSession, NoiseSessionError, createNoisePrologue } from './noise.js'
export type { NoiseIkSessionOptions } from './noise.js'
