import { describe, it, expect, afterEach } from 'vitest';
import { mkdtemp, rm, stat, writeFile, readFile, symlink, link } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { loadIdentity, loadTrustedPeers, trustPeer, removeTrustedPeer } from '../src/core/identity.js';
import { generateKeyPair } from '../src/vendor/remote-crypto/index.js';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const run=promisify(execFile);
async function verifyWindowsACL(dir:string){
  const script=`$ErrorActionPreference='Stop'
  $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  foreach($p in @($env:DL_TEST_DIR,(Join-Path $env:DL_TEST_DIR 'desktop-link-identity.json'),(Join-Path $env:DL_TEST_DIR 'desktop-link-trusted.json'))){
    if(Test-Path -LiteralPath $p){
      $a=(Get-Item -LiteralPath $p).GetAccessControl()
      if($p -eq $env:DL_TEST_DIR -and -not $a.AreAccessRulesProtected){throw 'Unprotected ACL'}
      $rules=$a.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])
      if($rules.Count -ne 1){throw 'Unexpected rule count'}
      foreach($r in $rules){if($r.IdentityReference.Value -ne $sid -or $r.AccessControlType -ne 'Allow' -or $r.FileSystemRights -ne 'FullControl'){throw 'Unexpected access'}}
    }
  }`;
  await run(join(process.env.SystemRoot??'C:\\Windows','System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{windowsHide:true,env:{...process.env,DL_TEST_DIR:dir},timeout:10000});
}
const temporary: string[] = [];
async function directory(): Promise<string> { const dir = await mkdtemp(join(tmpdir(), 'desktop-link-identity-')); temporary.push(dir); return dir; }
afterEach(async () => { for (const dir of temporary.splice(0)) { const absolute = resolve(dir); if (!absolute.startsWith(join(tmpdir(), 'desktop-link-identity-'))) throw new Error('Unexpected cleanup path'); await rm(absolute, { recursive: true, force: true }); } });
describe('separate Desktop Link identity and explicit pins', () => {
  it('persists its own identity with restrictive directory/file permissions', async () => {
    const dir = await directory();
    const identity = await loadIdentity(dir, 'First');
    expect(await loadIdentity(dir, 'Rename does not regenerate')).toEqual(identity);
    if (process.platform !== 'win32') {
      expect((await stat(dir)).mode & 0o777).toBe(0o700);
      expect((await stat(join(dir, 'desktop-link-identity.json'))).mode & 0o777).toBe(0o600);
    } else await verifyWindowsACL(dir);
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
    if(process.platform !== 'win32') expect((await stat(join(dir, 'desktop-link-trusted.json'))).mode & 0o777).toBe(0o600);
    else await verifyWindowsACL(dir);
    const changed = { ...peer, publicKey: generateKeyPair().publicKey };
    await expect(trustPeer(dir, changed)).rejects.toThrow(/changed/);
    expect(await loadTrustedPeers(dir)).toEqual([peer]);
    await removeTrustedPeer(dir, peer.id);
    await trustPeer(dir, changed);
    expect(await loadTrustedPeers(dir)).toEqual([changed]);
  });
  it.skipIf(process.platform === 'win32')('rejects identity and trust-store symlinks without reading their targets (POSIX; Windows symlink privilege unavailable)', async () => {
    const dir = await directory();
    const other = await directory();
    const target = join(other, 'unrelated.json'); await writeFile(target, 'unrelated data');
    await symlink(target, join(dir, 'desktop-link-identity.json'));
    await expect(loadIdentity(dir, 'Me')).rejects.toThrow();
    await symlink(target, join(dir, 'desktop-link-trusted.json'));
    await expect(loadTrustedPeers(dir)).rejects.toThrow();
    expect(await readFile(target, 'utf8')).toBe('unrelated data');
  });
  it('rejects hard-linked private stores on every platform without altering the target', async()=>{
    const dir=await directory(),other=await directory(),target=join(other,'unrelated.json');await writeFile(target,'unrelated data');
    await link(target,join(dir,'desktop-link-identity.json'));await expect(loadIdentity(dir,'Me')).rejects.toThrow();
    await link(target,join(dir,'desktop-link-trusted.json'));await expect(loadTrustedPeers(dir)).rejects.toThrow();
    expect(await readFile(target,'utf8')).toBe('unrelated data');
  });
  it('handles concurrent first identity creation without replacing an existing identity', async () => {
    const dir = await directory();
    const all = await Promise.all(Array.from({ length: 5 }, () => loadIdentity(dir, 'Me')));
    expect(all.every(identity => identity.id === all[0]!.id && identity.privateKey === all[0]!.privateKey)).toBe(true);
  });
});
