import assert from 'node:assert/strict'
import {verifyMacPackage} from './verify-macos.mjs'
import { readFile, stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),p=JSON.parse(await readFile(resolve(root,'package.json'),'utf8'))
if(process.platform==='win32')await verifyMacPackage(root)
assert.equal(p.name,'dsh-desktop-link');assert.equal(p.dsh.bundle.patch,'./cordis.patch.yml');assert(!p.dependencies['ds-harness-remote'])
for(const file of ['dist/index.js','dist/client.js','dist/server.js','cordis.patch.yml','LICENSE','THIRD_PARTY_NOTICES.md','README.md','icon.svg','locale/zh.json','locale/en.json']){assert((await stat(resolve(root,file))).isFile(),file)}
for(const file of ['dist/index.js','dist/client.js','dist/server.js']){const r=spawnSync(process.execPath,['--check',resolve(root,file)],{encoding:'utf8'});assert.equal(r.status,0,r.stderr)}
for(const locale of ['zh','en']){const v=JSON.parse(await readFile(resolve(root,`locale/${locale}.json`),'utf8'));assert(v.meta.title&&v.meta.description)}
const icon=await readFile(resolve(root,'icon.svg'),'utf8');assert(icon.includes('viewBox="0 0 36 36"'));assert(!/<(?:script|image|foreignObject|style)\b/i.test(icon));assert(Buffer.byteLength(icon)<256*1024)
console.log('Package, syntax, independent dependency boundary, display resources verified; rendered UI and real remote desktops require manual acceptance.')
