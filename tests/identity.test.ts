import { describe, it, expect, afterEach } from 'vitest';
import { mkdtemp, rm, stat, writeFile, readFile, symlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { loadIdentity, loadTrustedPeers, trustPeer, removeTrustedPeer } from '../src/core/identity.js';
import { generateKeyPair } from '../src/vendor/remote-crypto/index.js';
const temporary: string[] = [];
async function directory(): Promise<string> { const dir = await mkdtemp(join(tmpdir(), 'desktop-link-identity-')); temporary.push(dir); return dir; }
afterEach(async () => { for (const dir of temporary.splice(0)) { const absolute = resolve(dir); if (!absolute.startsWith(join(tmpdir(), 'desktop-link-identity-'))) throw new Error('Unexpected cleanup path'); await rm(absolute, { recursive: true, force: true }); } });
describe('separate Desktop Link identity and explicit pins', () => {
  it('persists its own identity with restrictive directory/file permissions', async () => {
    const dir = await directory();
    const identity = await loadIdentity(dir, 'First');
    expect(await loadIdentity(dir, 'Rename does not regenerate')).toEqual(identity);
    expect((await stat(dir)).mode & 0o777).toBe(0o700);
    expect((await stat(join(dir, 'desktop-link-identity.json'))).mode & 0o777).toBe(0o600);
    expect(await loadTrustedPeers(dir)).toEqual([]);
  });
  it('never regenerates malformed or inconsistent existing key pairs', async () => {
    const dir = await directory();
    const identity = await loadIdentity(dir, 'Me');
    const file = join(dir, 'desktop-link-identity.json');
    await writeFile(file, '{broken');
    await expect(loadIdentity(dir, 'Me')).rejects.toThrow();
    expect(await readFile(file, 'utf8')).toBe('{broken');
    await writeFile(file, JSON.stringify({ ...identity, publicKey: generateKeyPair().publicKey }));
    await expect(loadIdentity(dir, 'Me')).rejects.toThrow(/inconsistent/);
  });
  it('requires deliberate removal before changed-key repin', async () => {
    const dir = await directory();
    const peer = { id: 'peer', name: 'Other machine', publicKey: generateKeyPair().publicKey };
    await trustPeer(dir, peer);
    expect(await loadTrustedPeers(dir)).toEqual([peer]);
    expect((await stat(join(dir, 'desktop-link-trusted.json'))).mode & 0o777).toBe(0o600);
    const changed = { ...peer, publicKey: generateKeyPair().publicKey };
    await expect(trustPeer(dir, changed)).rejects.toThrow(/changed/);
    expect(await loadTrustedPeers(dir)).toEqual([peer]);
    await removeTrustedPeer(dir, peer.id);
    await trustPeer(dir, changed);
    expect(await loadTrustedPeers(dir)).toEqual([changed]);
  });
  it('rejects identity and trust-store symlinks without reading their targets', async () => {
    const dir = await directory();
    const other = await directory();
    const target = join(other, 'unrelated.json'); await writeFile(target, 'unrelated data');
    await symlink(target, join(dir, 'desktop-link-identity.json'));
    await expect(loadIdentity(dir, 'Me')).rejects.toThrow();
    await symlink(target, join(dir, 'desktop-link-trusted.json'));
    await expect(loadTrustedPeers(dir)).rejects.toThrow();
    expect(await readFile(target, 'utf8')).toBe('unrelated data');
  });
  it('handles concurrent first identity creation without replacing an existing identity', async () => {
    const dir = await directory();
    const all = await Promise.all(Array.from({ length: 5 }, () => loadIdentity(dir, 'Me')));
    expect(all.every(identity => identity.id === all[0]!.id && identity.privateKey === all[0]!.privateKey)).toBe(true);
  });
});
