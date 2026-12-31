import { mkdir,copyFile,readFile,writeFile,readdir,lstat,chmod } from 'node:fs/promises'
import { resolve,dirname,relative,join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const manifest=JSON.parse(await readFile(join(root,'package.json'),'utf8')),version=manifest.version
if(version==='0.2.0'||!version.includes('preview'))throw new Error('Only a NEW unpublished preview version may be packaged by this script')
const stage=join(root,'artifacts',`release-${version}-${Date.now()}`),pkg=join(stage,'dsh-desktop-link');await mkdir(pkg,{recursive:true})
const entries=['package.json','cordis.patch.yml','LICENSE','THIRD_PARTY_NOTICES.md','README.md','icon.svg','locale','docs','dist','native/Package.swift','native/Sources','native/Tests','native/build-macos-direct.sh','native/scripts/check_read_only.py']
async function copyTree(source,target){
  const stat=await lstat(source);if(stat.isSymbolicLink())throw new Error('Release must not include symlinks')
  if(stat.isDirectory()){await mkdir(target,{recursive:true});for(const name of await readdir(source))await copyTree(join(source,name),join(target,name));return}
  if(source.endsWith('DEPLOYMENT-FINAL.md'))return // Local deployment receipt, not part of the portable package.
  if(!stat.isFile())throw new Error('Unexpected release file');if(source.endsWith('.map'))return
  if(stat.size>8*1024*1024)throw new Error('Unexpected oversized file')
  const bytes=await readFile(source)
  if(source.endsWith('build-macos-direct.sh')){await mkdir(dirname(target),{recursive:true});await writeFile(target,bytes.toString('utf8').replaceAll('\r\n','\n'));return}
  if(/\.(?:md|js|json|yml|yaml|ts)$/.test(source)&&/BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY|github_pat_|gh[pousr]_[A-Za-z0-9]{20,}/.test(bytes.toString('utf8')))throw new Error('Potential secret in release file')
  await mkdir(dirname(target),{recursive:true});await copyFile(source,target)
}
for(const entry of entries)await copyTree(join(root,entry),join(pkg,entry))
// Download artifact is self-contained JS. Keep source dependencies/dev tools in
// repository manifest, not in the install manifest (local DSH links do not
// install transitive dependencies into the linked package directory).
const installManifest={...manifest,dependencies:{}}
delete installManifest.devDependencies;delete installManifest.pnpm;delete installManifest.scripts
await writeFile(join(pkg,'package.json'),JSON.stringify(installManifest,null,2)+'\n')
// Exact allowlist: no experimental Framework EXE, tests, compiler response files,
// credentials or build directories are included. Universal macOS bytes retained.
for(const name of ['desktop-link-helper','desktop-link-helper-universal']){
  const source=join(root,'native/bin',name),target=join(pkg,'native/bin',name);await mkdir(dirname(target),{recursive:true});await copyTree(source,target);await chmod(target,0o755)
  const hash=createHash('sha256').update(await readFile(source)).digest('hex')
  if(process.platform==='win32'&&hash!=='14e4fbcb2d0fd77a7efce113762880b5bd46ebc03eb96c1c8c38de6375662507')throw new Error('Preserved v0.2.0 macOS helper hash mismatch')
}
for(const name of ['desktop-link-helper.dll','desktop-link-helper.runtimeconfig.json']){const target=join(pkg,'native/bin/win32-x64',name);await mkdir(dirname(target),{recursive:true});await copyTree(join(root,'native/bin/win32-x64',name),target)}
const zip=join(stage,`desktop-link-${version}-macos-windows.zip`)
// Python's standard ZIP writer preserves POSIX execute modes on Mac even when
// assembling on Windows. Uses the existing DSH Python, never downloads tooling.
const python=process.env.DSH_PACKAGE_PYTHON
if(!python)throw new Error('Set DSH_PACKAGE_PYTHON to an existing Python executable for cross-platform packaging')
const script=`import os,sys,zipfile,stat\nroot,out=sys.argv[1:]\nwith zipfile.ZipFile(out,'x',zipfile.ZIP_DEFLATED) as z:\n for base,dirs,files in os.walk(root):\n  for name in sorted(files):\n   path=os.path.join(base,name); rel=os.path.relpath(path,os.path.dirname(root)).replace(os.sep,'/'); info=zipfile.ZipInfo(rel); info.create_system=3; info.compress_type=zipfile.ZIP_DEFLATED; mode=0o755 if name in ('desktop-link-helper','desktop-link-helper-universal') else 0o644; info.external_attr=(stat.S_IFREG|mode)<<16; z.writestr(info,open(path,'rb').read())\n`
const r=spawnSync(python,['-c',script,pkg,zip],{stdio:'inherit',timeout:30000});if(r.error)throw r.error;if(r.status!==0)throw new Error('ZIP creation failed')
const hash=createHash('sha256').update(await readFile(zip)).digest('hex');await writeFile(join(stage,`desktop-link-${version}-SHA256.txt`),`${hash}  ${zip.split(/[\\/]/).at(-1)}\n`)
console.log('Created unpublished unified test package:',relative(root,zip),'SHA256',hash)
