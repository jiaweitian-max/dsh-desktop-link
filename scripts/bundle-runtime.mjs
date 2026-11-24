import {createRequire} from 'node:module'
import {dirname,resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {readFile,writeFile,mkdir,realpath} from 'node:fs/promises'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),require=createRequire(join(root,'package.json'))
// Use the existing pinned dev-tool esbuild binary; no install/build scripts run.
const vitestRequire=createRequire(require.resolve('vitest/package.json')),viteRequire=createRequire(vitestRequire.resolve('vite/package.json')),esbuildRequire=createRequire(viteRequire.resolve('esbuild/package.json'))
const platform=process.platform==='win32'?'win32':process.platform==='darwin'?'darwin':'linux'
const binary=esbuildRequire.resolve(`@esbuild/${platform}-${process.arch}/${platform==='win32'?'esbuild.exe':'bin/esbuild'}`)
for(const [source,target]of [['src/host/plugin.ts','dist/main.js'],['src/server/main.ts','dist/server.js']]){
  const args=[join(root,source),'--bundle','--platform=node','--format=esm','--target=node24',`--outfile=${join(root,target)}`,'--external:bufferutil','--external:utf-8-validate','--legal-comments=eof','--banner:js=import { createRequire as __dshCreateRequire } from "node:module"; const require = __dshCreateRequire(import.meta.url);']
  const r=spawnSync(binary,args,{stdio:'inherit',timeout:30000});if(r.error)throw r.error;if(r.status!==0)throw new Error('Self-contained runtime bundle failed')
}
for(const target of ['dist/index.js','dist/host-entry.js'])await writeFile(join(root,target),'export * from "./main.js";\n')
// Retain every runtime dependency license in the actual download. Includes
// clatterjs transitive noble versions (different from our direct pinned versions).
const modules=[['zod',require],['ws',require],['@noble/curves',require],['@noble/hashes',require],['@noble/ciphers',require],['@lukeburns/clatterjs',require]]
const clatterPath=await realpath(join(root,'node_modules/@lukeburns/clatterjs/dist/index.js')),clatterRequire=createRequire(clatterPath)
for(const n of ['@noble/curves','@noble/hashes','@noble/ciphers','@noble/post-quantum'])modules.push([n,clatterRequire])
const seen=new Set(),parts=[]
for(const [name,resolver]of modules){
  let entry;if(name==='@lukeburns/clatterjs')entry=clatterPath;else try{entry=resolver.resolve(`${name}/package.json`)}catch{entry=resolver.resolve(name)}
  let directory=dirname(entry),manifest
  while(directory!==dirname(directory)){try{const m=JSON.parse(await readFile(join(directory,'package.json'),'utf8'));if(m.name===name){manifest=m;break}}catch{}directory=dirname(directory)}
  if(!manifest)throw new Error(`Cannot locate runtime license manifest for ${name}`)
  const key=`${name}@${manifest.version}`;if(seen.has(key))continue;seen.add(key)
  let license;for(const filename of ['LICENSE','LICENSE.md','LICENSE.txt'])try{license=await readFile(join(directory,filename),'utf8');break}catch{}
  if(!license)throw new Error(`Missing runtime license for ${key}`)
  parts.push(`## ${key}\n\n${license.trim()}\n`)
}
await mkdir(join(root,'dist/licenses'),{recursive:true});await writeFile(join(root,'dist/licenses/RUNTIME-NOTICES.md'),'# Bundled runtime dependency licenses\n\n'+parts.join('\n'))
console.log('Bundled runtime dependencies: end-user plugin installation needs no npm network fetch or manual compilation.')
