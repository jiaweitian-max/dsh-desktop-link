import { mkdir,copyFile,readFile,writeFile,readdir,lstat } from 'node:fs/promises'
import { resolve,dirname,relative,join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const manifest=JSON.parse(await readFile(join(root,'package.json'),'utf8'))
const version=manifest.version
// Never clear/reuse a published directory; refuse an existing destination.
const staging=join(root,'artifacts',`release-${version}-${Date.now()}`),pkg=join(staging,'dsh-desktop-link')
await mkdir(pkg,{recursive:true})
const files=['package.json','cordis.patch.yml','LICENSE','THIRD_PARTY_NOTICES.md','README.md','icon.svg','locale','docs','dist','native/bin']
async function copyTree(source,target){
  const stat=await lstat(source)
  if(stat.isSymbolicLink())throw new Error('Release must not include symlinks')
  if(stat.isDirectory()){await mkdir(target,{recursive:true});for(const name of await readdir(source))await copyTree(join(source,name),join(target,name));return}
  if(!stat.isFile())throw new Error('Unexpected release file')
  // Runtime source maps are unnecessary for installation and omitted from download.
  if(source.endsWith('.map'))return
  if(stat.size>8*1024*1024)throw new Error('Unexpected oversized release file')
  const bytes=await readFile(source)
  if(/\.(?:md|js|json|yml|yaml|ts)$/.test(source)){
    const text=bytes.toString('utf8')
    if(/\/Users\/|\/Applications\/|BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY|github_pat_|gh[pousr]_[A-Za-z0-9]{20,}/.test(text))throw new Error('Potential private data in '+relative(root,source))
  }else if(source.includes('native/bin')&&(bytes.includes(Buffer.from('/Users/'))||bytes.includes(Buffer.from('/Applications/'))))throw new Error('Machine path in native binary')
  await copyFile(source,target)
}
for(const file of files)await copyTree(join(root,file),join(pkg,file))
const zip=join(staging,`desktop-link-${version}-macos.zip`)
const result=spawnSync('/usr/bin/zip',['-q','-r',zip,'dsh-desktop-link'],{cwd:staging,encoding:'utf8'})
if(result.status!==0)throw new Error(result.stderr||'ZIP creation failed')
const hash=createHash('sha256').update(await readFile(zip)).digest('hex')
await writeFile(join(staging,`desktop-link-${version}-SHA256.txt`),`${hash}  desktop-link-${version}-macos.zip\n`)
console.log('Created',relative(root,zip),'SHA256',hash)
