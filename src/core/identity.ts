import { constants } from 'node:fs';
import { secureWindowsDirectory } from './windows-store.js';
import { chmod, lstat, mkdir, open, link, unlink, rename } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { generateKeyPair, fromBase64Url } from '../vendor/remote-crypto/index.js';
import { deviceDescriptorSchema, publicKeySchema, type DeviceDescriptor } from './protocol.js';

export interface DeviceIdentity extends DeviceDescriptor { privateKey: string }
const identitySchema = deviceDescriptorSchema.extend({ privateKey: publicKeySchema }).strict();
const trustSchema = z.array(deviceDescriptorSchema).max(256).refine(peers => new Set(peers.map(peer => peer.id)).size === peers.length, 'Duplicate peer identity');
const IDENTITY_FILE = 'desktop-link-identity.json';
const TRUST_FILE = 'desktop-link-trusted.json';
async function isolatedDirectory(directory: string): Promise<string> {
  const path = resolve(directory);
  await mkdir(path, { recursive: true, mode: 0o700 });
  const stat = await lstat(path);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Identity directory must be a real directory');
  if (process.platform === 'win32') await secureWindowsDirectory(path);
  else await chmod(path, 0o700);
  return path;
}
async function readPrivate(path: string): Promise<unknown> {
  // Windows has no O_NOFOLLOW guarantee: reject links before opening and
  // compare file identity afterwards. The protected parent denies other users.
  const before = await lstat(path);
  if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1) throw new Error('Invalid private store file');
  const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > 128 * 1024 || stat.nlink !== 1 || stat.dev !== before.dev || stat.ino !== before.ino) throw new Error('Invalid private store file');
    if (process.platform !== 'win32') await handle.chmod(0o600);
    return JSON.parse(await handle.readFile('utf8'));
  } finally { await handle.close(); }
}
function missing(error: unknown): boolean { return (error as NodeJS.ErrnoException).code === 'ENOENT'; }
async function createPrivate(path: string, value: unknown): Promise<boolean> {
  const temp = `${path}.${randomUUID()}.tmp`;
  const handle = await open(temp, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600);
  try {
    try { await handle.writeFile(JSON.stringify(value)); await handle.sync(); } finally { await handle.close(); }
    try {
      await link(temp, path);
      return true;
    } catch (error) { if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false; throw error; }
  } finally { await unlink(temp); }
}
export async function loadIdentity(directory: string, name: string): Promise<DeviceIdentity> {
  deviceDescriptorSchema.shape.name.parse(name);
  const path = join(await isolatedDirectory(directory), IDENTITY_FILE);
  let raw: unknown;
  try { raw = await readPrivate(path); }
  catch (error) {
    if (!missing(error)) throw error;
    const identity = { id: randomUUID(), name, ...generateKeyPair() };
    await createPrivate(path, identity);
    raw = await readPrivate(path);
  }
  const identity = identitySchema.parse(raw);
  const derived = generateKeyPair(fromBase64Url(identity.privateKey));
  if (derived.publicKey !== identity.publicKey) throw new Error('Desktop Link identity key pair is inconsistent; refusing regeneration');
  return identity;
}
export async function loadTrustedPeers(directory: string): Promise<DeviceDescriptor[]> {
  const path = join(await isolatedDirectory(directory), TRUST_FILE);
  try { return trustSchema.parse(await readPrivate(path)); }
  catch (error) { if (missing(error)) return []; throw error; }
}
// Cross-process exclusion: fail instead of racing a pin update or recovering a stale lock silently.
async function updateTrust(directory: string, update: (peers: DeviceDescriptor[]) => DeviceDescriptor[]): Promise<void> {
  const dir = await isolatedDirectory(directory);
  const lockPath = join(dir, '.desktop-link-trust.lock');
  const lock = await open(lockPath, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600);
  try {
    const peers = update(await loadTrustedPeers(dir));
    const path = join(dir, TRUST_FILE);
    // Never follow an existing symlink or overwrite a hard-linked credential file.
    try { await readPrivate(path); } catch (error) { if (!missing(error)) throw error; }
    const validated = trustSchema.parse(peers);
    const temp = `${path}.${randomUUID()}.tmp`;
    const handle = await open(temp, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600);
    try {
      try { await handle.writeFile(JSON.stringify(validated)); await handle.sync(); } finally { await handle.close(); }
      // Atomic replacement keeps readers from observing partial JSON. `path` and
      // `temp` are fixed checked files in the isolated directory, never caller paths.
      await rename(temp, path);
    } finally {
      try { await unlink(temp); } catch (error) { if (!missing(error)) throw error; }
    }
  } finally { await lock.close(); await unlink(lockPath); }
}
export async function trustPeer(directory: string, peer: DeviceDescriptor): Promise<void> {
  const validated = deviceDescriptorSchema.parse(peer);
  await updateTrust(directory, peers => {
    const existing = peers.find(item => item.id === validated.id);
    if (existing && existing.publicKey !== validated.publicKey) throw new Error('Peer key changed; remove the existing pin explicitly before trusting again');
    return existing ? peers.map(item => item.id === validated.id ? validated : item) : [...peers, validated];
  });
}
export async function removeTrustedPeer(directory: string, id: string): Promise<void> {
  deviceDescriptorSchema.shape.id.parse(id);
  await updateTrust(directory, peers => peers.filter(peer => peer.id !== id));
}
