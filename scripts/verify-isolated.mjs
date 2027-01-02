// Validate the actual self-contained Host bundle in a clean directory without
// node_modules. ONLY status/schema/nativeStatus/stop; no start/input/trust/grants.
import {mkdtemp,mkdir,copyFile,writeFile,readFile,rm} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
const root=resolve('.'),dir=await mkdtemp(join(tmpdir(),'desktop-link-isolated-'))
try{
  await mkdir(join(dir,'dist'),{recursive:true});await mkdir(join(dir,'native/bin/win32-x64'),{recursive:true})
  await copyFile(join(root,'dist/main.js'),join(dir,'dist/main.js'))
  for(const file of ['desktop-link-helper.dll','desktop-link-helper.runtimeconfig.json'])await copyFile(join(root,'native/bin/win32-x64',file),join(dir,'native/bin/win32-x64',file))
  const {version}=JSON.parse(await readFile(join(root,'package.json'),'utf8'))
  await writeFile(join(dir,'package.json'),JSON.stringify({name:'dsh-desktop-link',type:'module',version,dependencies:{}}))
  await writeFile(join(dir,'probe.mjs'),`
import assert from 'node:assert/strict';import{Readable}from'node:stream';import{apply}from'./dist/main.js';
let route,runtime;const disposers=[];const browser={};const api={};let admitted=browser;
const connection={browserPeer:browser,admit:()=>({peer:admitted})};
const credentials={readRecord:async()=>undefined,modifyRecord:async()=>{throw new Error('Unexpected credential write')}};
const ctx={connection,credentials,webServer:{register:r=>{route=r;return()=>{}}},inject:(deps,cb)=>{if(deps.includes('connection'))return cb(ctx)},effect:fn=>{const d=fn();if(d)disposers.push(d)},provide:(_key,value)=>{runtime=value}};
async function call(endpoint,payload={},peer=browser){admitted=peer;const req=Readable.from([Buffer.from(JSON.stringify({type:'client-request',rpcId:'probe',method:endpoint,payload}))]);req.method='POST';req.url='/desktop-link-v1/'+endpoint;req.headers={'content-type':'application/json'};let output;const res={destroyed:false,writeHead:()=>{},end:s=>output=s};await route.handler(req,res);return JSON.parse(output).result}
try{await apply(ctx);assert(route&&runtime);const state=await call('status');assert.equal(state.ok,true);assert.equal(state.value.version,${JSON.stringify(version)});assert.equal(state.value.endpoint.enabled,false);assert.equal(state.value.hosting,undefined);assert.equal(state.value.viewing,undefined);
if(process.platform==='win32'){assert.equal(state.value.native.helperAvailable,true);assert.equal(state.value.native.canHost,true);const native=await call('nativeStatus');assert.equal(native.ok,true);assert.equal(native.value.status.capturing,false);assert.equal(native.value.status.platform,'win32');assert.equal(native.value.status.directAccess,true);assert.equal(native.value.status.permanentAccess,true);}
for(const endpoint of ['approve','trust','frame','input','endpoint.enable'])assert.equal((await call(endpoint,{},api)).ok,false);assert.equal((await call('stop',{},api)).ok,true);console.log('Isolated installation bundle PASS: no node_modules, no runtime npm resolution, correct helper root, native status only, user-only authority fence.');
}finally{for(const dispose of disposers.reverse())await dispose()}
`)
  const env={...process.env,DSH_HOME:join(dir,'owned-home'),DSH_PROFILE_DIR:join(dir,'owned-profile')}
  const r=spawnSync(process.execPath,[join(dir,'probe.mjs')],{stdio:'inherit',env,timeout:30000,cwd:dir})
  if(r.error)throw r.error;if(r.status!==0)throw new Error('Clean install-bundle probe failed')
}finally{
  const absolute=resolve(dir);if(!absolute.startsWith(join(tmpdir(),'desktop-link-isolated-')))throw new Error('Unexpected owned cleanup path')
  await rm(absolute,{recursive:true,force:true})
}
