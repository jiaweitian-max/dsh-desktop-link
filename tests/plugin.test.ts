import { afterEach, describe, it, expect, vi } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Readable } from 'node:stream'
import { apply,localDesktopPeer } from '../src/host/plugin.js'
import type { DesktopRuntime } from '../src/host/runtime.js'
const cleanup:(()=>Promise<unknown>)[]=[]
afterEach(async()=>{vi.unstubAllEnvs();while(cleanup.length)await cleanup.pop()!()})
describe('DSH Host RPC authority boundary (no native or network)',()=>{
  it('distinguishes verified Electron peers from API owners, including mixed headers and duplicate cookies',()=>{
    const desktop={principal:{kind:'owner'}},api={principal:{kind:'owner'}},browserPeer={}
    const cookie='dsh-desktop-session='+'a'.repeat(43)
    const connection={browserPeer,authentication:{authenticate:({headers}:any)=>headers.cookie===cookie&&Object.keys(headers).length===1?{peer:desktop}:{rejection:401}}}
    expect(localDesktopPeer(connection,browserPeer,{})).toBe(true)
    expect(localDesktopPeer(connection,desktop,{cookie:'other=value; '+cookie})).toBe(true)
    expect(localDesktopPeer(connection,api,{cookie})).toBe(false)
    expect(localDesktopPeer(connection,desktop,{cookie:cookie+'; '+cookie})).toBe(false)
    expect(localDesktopPeer(connection,desktop,{cookie:cookie+'b'})).toBe(false)
    expect(localDesktopPeer(connection,api,{})).toBe(false)
    expect(localDesktopPeer({},undefined,{})).toBe(false)
  })
  it('registers a local UI-only frame/control surface; API peers cannot approve, trust or read pixels',async()=>{
    const home=await mkdtemp(join(tmpdir(),'desktop-link-plugin-'));cleanup.push(()=>rm(home,{recursive:true,force:true}));vi.stubEnv('DSH_HOME',home)
    const browserPeer={principal:{kind:'owner'}},apiPeer={principal:{kind:'owner'}}
    let handler:any,runtime:DesktopRuntime|undefined
    const connection={browserPeer,admit:()=>({peer:browserPeer}),rpc:{handle:()=>{}},fetch:{register:()=>{throw new Error('Unexpected exact Fetch route')}}}
    const credentials={readRecord:async()=>undefined,modifyRecord:async()=>{throw new Error('Unexpected credential write')}}
    const ctx={connection,credentials,webServer:{register:(route:any)=>{handler=async(endpoint:string,payload:unknown,_signal:AbortSignal,peer:any)=>{const req=Readable.from([Buffer.from(JSON.stringify({type:'client-request',rpcId:'test',method:endpoint,payload}))]) as any;req.method='POST';req.url='/desktop-link-v1/'+endpoint;req.headers={'content-type':'application/json'};(connection as any).admit=()=>({peer});let output='';const res={destroyed:false,writeHead:()=>{},end:(text:string)=>{output=text}};await route.handler(req,res);return JSON.parse(output).result}}},get:(key:string)=>key==='connection'?connection:credentials,effect:(effect:()=>undefined|(()=>Promise<void>))=>{const disposer=effect();if(disposer)cleanup.push(disposer)},provide:(key:string,value:DesktopRuntime)=>{expect(key).toBe('desktopLink');runtime=value},inject:(deps:string[],callback:(ctx:any)=>unknown)=>{if(deps.includes('connection'))return callback(ctx)}}
    await apply(ctx)
    for(const [action,payload]of [
      ['approve',{requestId:'r',sourceId:'1',mode:'control'}],['trust',{peerId:'p',publicKey:'x'}],['configure',{url:'wss://example.com/desktop-link/v1',token:'x'.repeat(48)}],['frame',{sessionId:'s'}],['endpoint.enable',{}],['endpoint.disable',{}],['remote.connect',{}],['stream.enable',{}],['stream.disable',{}],['direct.revoke',{}],['approve',{requestId:'r',sourceId:'1',mode:'control',remember:true}],['approve',{requestId:'r',sourceId:'1',mode:'control',remember:'permanent'}],['remote.preview',{}],['input',{sessionId:'s',event:{type:'key',code:'KeyA',down:true}}],
    ]){const result=await handler(action,payload,new AbortController().signal,apiPeer);expect(result.ok).toBe(false);expect(result.error.message).toContain('API Peer')}
    expect((await handler('status',{},new AbortController().signal,apiPeer)).ok).toBe(true)
    expect((await handler('input.release',{sessionId:'s'},new AbortController().signal,apiPeer)).ok).toBe(false)
    expect((await handler('stop',{},new AbortController().signal,apiPeer)).ok).toBe(true)
    expect((await handler('frame',{sessionId:'s'},new AbortController().signal,browserPeer))).toEqual({ok:true,value:null})
    expect(runtime?.status().hosting).toBeUndefined()
  })
})
