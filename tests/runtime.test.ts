import { afterEach, describe, it, expect, vi } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { createRelayServer } from '../src/server/server.js'
import { DesktopRuntime, type ServerSettings } from '../src/host/runtime.js'
import type { NativeBackend } from '../src/host/native-client.js'
import type { InputEvent } from '../src/core/protocol.js'
import type { ViewerEvents, ViewerFactory, ViewerFrame } from '../src/host/viewer-window.js'

class MockNative extends EventEmitter implements NativeBackend {
  starts:{sourceId:string;control:boolean;peer?:{name:string;fingerprint:string}}[]=[]
  inputs:InputEvent[]=[]
  stops=0
  capturing=false
  async status(){return {platform:'darwin',screenRecording:true,accessibility:true,capturing:this.capturing}}
  async sources(){return [{id:'1',name:'Mock display',width:1440,height:900}]}
  async start(sourceId:string,control:boolean,peer?:{name:string;fingerprint:string}){this.starts.push({sourceId,control,peer});this.capturing=true}
  async input(event:InputEvent){if(!this.capturing)throw new Error('Inactive helper');this.inputs.push(event)}
  async stop(){this.stops++;this.capturing=false}
  async close(){await this.stop();this.removeAllListeners()}
}
const cleanups:(()=>Promise<unknown>)[]=[]
afterEach(async()=>{while(cleanups.length)await cleanups.pop()!()})
function changedUntil(runtime:DesktopRuntime,check:()=>boolean):Promise<void>{
  if(check())return Promise.resolve()
  return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{runtime.off('changed',listener);reject(new Error('Runtime condition timeout'))},5000);const listener=()=>{if(check()){clearTimeout(timer);runtime.off('changed',listener);resolve()}};runtime.on('changed',listener)})
}
async function pair(openViewer?:ViewerFactory){
  const directory=await mkdtemp(join(tmpdir(),'desktop-link-runtime-'));cleanups.push(()=>rm(directory,{recursive:true,force:true}))
  const server=await createRelayServer({token:'x'.repeat(48)});cleanups.push(()=>server.close())
  let now=Date.now()
  const setting:ServerSettings={url:server.url,token:'x'.repeat(48)}
  const nativeA=new MockNative(),nativeB=new MockNative()
  const create=(name:string,native:MockNative)=>new DesktopRuntime({directory:join(directory,name),name,native,openViewer,now:()=>now,readSettings:async()=>setting,saveSettings:async()=>{}})
  const a=create('a',nativeA),b=create('b',nativeB);cleanups.push(()=>a.close());cleanups.push(()=>b.close())
  await a.initialize();await b.initialize();await a.connect();await b.connect()
  await changedUntil(a,()=>a.status().devices.length===1)
  await changedUntil(b,()=>b.status().devices.length===1)
  const aid=a.status().identity!,bid=b.status().identity!
  await a.trust(bid.id,bid.publicKey);await b.trust(aid.id,aid.publicKey)
  return {a,b,aid,bid,nativeA,nativeB,advance:(ms:number)=>{now+=ms}}
}
describe('Desktop Host policy over real encrypted Relay / mock native only',()=>{
  it('never creates a Remote reconnect grant through a standalone relay',async()=>{
    const {a,b,bid,nativeB}=await pair()
    await a.request(bid.id,'control')
    await changedUntil(b,()=>b.status().pending.length===1)
    await expect(b.approve(b.status().pending[0].requestId,'1','control',true)).rejects.toThrow(/Remote/)
    expect(nativeB.starts).toHaveLength(0)
    expect(b.status().direct).toBeUndefined()
  })
  it('stop during source enumeration cancels approval before any native start',async()=>{
    const {a,b,bid,nativeB}=await pair();await a.request(bid.id,'view');await changedUntil(b,()=>b.status().pending.length===1)
    const p=b.status().pending[0];let release!:()=>void
    const original=nativeB.sources.bind(nativeB);nativeB.sources=async()=>{await new Promise<void>(resolve=>{release=resolve});return original()}
    const approved=b.approve(p.requestId,'1','view').then(()=>false,()=>true)
    await b.stop();release();expect(await approved).toBe(true);expect(nativeB.starts).toHaveLength(0);expect(b.status().hosting).toBeUndefined()
  })
  it('deny during native consent never delivers grant or leaves capture active',async()=>{
    const {a,b,bid,nativeB}=await pair();await a.request(bid.id,'control');await changedUntil(b,()=>b.status().pending.length===1)
    const p=b.status().pending[0];let release!:()=>void,entered!:()=>void
    const started=new Promise<void>(resolve=>{entered=resolve});const original=nativeB.start.bind(nativeB)
    nativeB.start=async(sourceId,control,peer)=>{entered();await new Promise<void>(resolve=>{release=resolve});await original(sourceId,control,peer)}
    const approved=b.approve(p.requestId,'1','control').then(()=>false,()=>true);await started
    await b.deny(p.requestId);release();expect(await approved).toBe(true);expect(b.status().hosting).toBeUndefined();expect(nativeB.capturing).toBe(false)
    await changedUntil(a,()=>!a.status().requesting);expect(a.status().viewing).toBeUndefined()
  })
  it('validates server URL and token before saving, keeps secrets out of configuration/status',async()=>{
    const directory=await mkdtemp(join(tmpdir(),'desktop-link-settings-'));cleanups.push(()=>rm(directory,{recursive:true,force:true}))
    let settings:ServerSettings|undefined
    const runtime=new DesktopRuntime({directory,name:'settings-test',native:new MockNative(),readSettings:async()=>settings,saveSettings:async(s)=>{settings=s}});cleanups.push(()=>runtime.close());await runtime.initialize()
    for(const invalid of [
      {url:'ws://example.com/desktop-link/v1',token:'x'.repeat(48)},
      {url:'wss://example.com/wrong',token:'x'.repeat(48)},
      {url:'wss://example.com/desktop-link/v1?token=secret',token:'x'.repeat(48)},
      {url:'wss://example.com/desktop-link/v1',token:'contains spaces '.repeat(4)},
    ])await expect(runtime.configure(invalid)).rejects.toThrow()
    expect(settings).toBeUndefined()
    await runtime.configure({url:'wss://example.com/desktop-link/v1',token:'x'.repeat(48)})
    expect(settings?.token).toBe('x'.repeat(48));expect(JSON.stringify(runtime.status())).not.toContain('x'.repeat(48))
  })
  it('does not capture after connection/pinning/request; local approval starts only its requested source and mode',async()=>{
    const {a,b,bid,nativeB}=await pair()
    expect(nativeB.starts).toHaveLength(0)
    await a.request(bid.id,'control')
    await changedUntil(b,()=>b.status().pending.length===1)
    expect(nativeB.starts).toHaveLength(0)
    const p=b.status().pending[0]
    await expect(b.approve(p.requestId,'missing','control')).rejects.toThrow()
    expect(nativeB.starts).toHaveLength(0)
    await b.approve(p.requestId,'1','view')
    await changedUntil(a,()=>!!a.status().viewing)
    expect(nativeB.starts).toHaveLength(1)
    expect(nativeB.starts[0].control).toBe(false)
    expect(nativeB.starts[0].peer?.fingerprint).toMatch(/^[A-F0-9]{64}$/)
    await expect(a.input(a.status().viewing!.sessionId,{type:'key',code:'KeyA',down:true})).rejects.toThrow('控制权')
    expect(nativeB.inputs).toHaveLength(0)
  })
  it('explicit deny never starts native capture and view requests cannot be escalated to control',async()=>{
    const {a,b,bid,nativeB}=await pair()
    await a.request(bid.id,'view');await changedUntil(b,()=>b.status().pending.length===1)
    const p=b.status().pending[0]
    await expect(b.approve(p.requestId,'1','control')).rejects.toThrow('提升')
    await b.deny(p.requestId);await changedUntil(a,()=>!a.status().requesting)
    expect(nativeB.starts).toHaveLength(0)
  })
  it('delivers only session-bound control and latest JPEG, then stops and rejects stale input',async()=>{
    const {a,b,bid,nativeB}=await pair()
    await a.request(bid.id,'control');await changedUntil(b,()=>b.status().pending.length===1)
    await b.approve(b.status().pending[0].requestId,'1','control');await changedUntil(a,()=>!!a.status().viewing)
    const id=a.status().viewing!.sessionId
    await b.heartbeat(id);await a.heartbeat(id)
    await a.input(id,{type:'key',code:'KeyA',down:true})
    await changedUntil(b,()=>nativeB.inputs.some(e=>e.type==='key'))
    const jpeg=Buffer.from([255,216,0,1,255,217])
    nativeB.emit('frame',{sequence:1,width:100,height:80,mime:'image/jpeg',base64:jpeg.toString('base64')})
    await changedUntil(a,()=>!!a.frameFor(id))
    expect(a.frameFor(id)?.bytes).toEqual(jpeg)
    expect(a.frameFor('wrong-session')).toBeUndefined()
    await b.stop();await changedUntil(a,()=>!a.status().viewing)
    expect(nativeB.capturing).toBe(false)
    expect(a.frameFor(id)).toBeUndefined()
    await expect(a.input(id,{type:'key',code:'KeyA',down:false})).rejects.toThrow()
  })
  it('releases inline keys on loss of focus but keeps the same approved session',async()=>{
    const {a,b,bid,nativeB}=await pair()
    await a.request(bid.id,'control');await changedUntil(b,()=>b.status().pending.length===1)
    await b.approve(b.status().pending[0].requestId,'1','control');await changedUntil(a,()=>!!a.status().viewing)
    const id=a.status().viewing!.sessionId
    await a.input(id,{type:'key',code:'KeyA',down:true})
    await a.input(id,{type:'button',button:'left',down:true,x:.4,y:.5})
    await a.releaseViewerKeys(id);await a.heartbeat(id)
    await vi.waitFor(()=>expect(nativeB.inputs.some(e=>e.type==='button'&&!e.down)).toBe(true))
    expect(nativeB.inputs.filter(e=>e.type==='key')).toEqual([{type:'key',code:'KeyA',down:true},{type:'key',code:'KeyA',down:false}])
    expect(a.status().viewing?.sessionId).toBe(id);expect(nativeB.capturing).toBe(true)
  })
  it('automatically presents an approved local request and retains viewing across focus changes',async()=>{
    let events!:ViewerEvents, opened=0, closed=0;const frames:ViewerFrame[]=[]
    const {a,b,bid,nativeB}=await pair(async(mode,locale,handlers)=>{
      opened++;events=handlers;expect([mode,locale]).toEqual(['control','zh']);return {frame:f=>frames.push(f),close:()=>{closed++}}
    })
    await a.request(bid.id,'control','zh');await changedUntil(b,()=>b.status().pending.length===1)
    expect(opened).toBe(0)
    await b.approve(b.status().pending[0].requestId,'1','control');await changedUntil(a,()=>a.status().presentation==='native')
    const id=a.status().viewing!.sessionId
    const jpeg=Buffer.from([255,216,0,1,255,217])
    nativeB.emit('frame',{sequence:1,width:100,height:80,mime:'image/jpeg',base64:jpeg.toString('base64')})
    await changedUntil(a,()=>frames.length===1)
    expect(frames[0].bytes).toEqual(jpeg);expect(opened).toBe(1)
    const key={type:'key',code:'KeyA',down:true} as const
    await a.input(id,key) // a DSH panel cannot inject into a native viewing session
    events.input(key);events.focus(true);events.input(key)
    await vi.waitFor(()=>expect(nativeB.inputs.some(e=>e.type==='key'&&e.down)).toBe(true))
    events.focus(false);events.input(key)
    await vi.waitFor(()=>expect(nativeB.inputs.some(e=>e.type==='key'&&!e.down)).toBe(true))
    expect(nativeB.inputs.filter(e=>e.type==='key')).toHaveLength(2)
    expect(a.status().viewing?.sessionId).toBe(id);expect(nativeB.capturing).toBe(true)
    events.closed(false);await changedUntil(b,()=>!b.status().hosting)
    expect(closed).toBe(1);expect(a.status().viewing).toBeUndefined();expect(nativeB.capturing).toBe(false)
  })
  it('falls back inline when the approved native viewer cannot launch',async()=>{
    const {a,b,bid}=await pair(async()=>{throw Error('Cannot launch')})
    await a.request(bid.id,'view','en');await changedUntil(b,()=>b.status().pending.length===1)
    await b.approve(b.status().pending[0].requestId,'1','view');await changedUntil(a,()=>a.status().presentation==='inline')
    expect(a.status().viewerNotice).toBe('inline-fallback')
    expect(a.status().viewing?.mode).toBe('view')
  })
  it('expires local/remote heartbeat lease, cannot preserve control just by sending ordinary input',async()=>{
    const {a,b,bid,nativeB,advance}=await pair()
    await a.request(bid.id,'control');await changedUntil(b,()=>b.status().pending.length===1)
    await b.approve(b.status().pending[0].requestId,'1','control');await changedUntil(a,()=>!!a.status().viewing)
    const id=a.status().viewing!.sessionId
    advance(5100)
    await changedUntil(b,()=>!b.status().hosting)
    expect(nativeB.capturing).toBe(false)
    await expect(a.input(id,{type:'move',x:.5,y:.5})).rejects.toThrow()
  })
  it('allows reverse initiation only after stop and fresh local approval, with a new session',async()=>{
    const {a,b,aid,bid,nativeA,nativeB}=await pair();await a.request(bid.id,'control');await changedUntil(b,()=>b.status().pending.length===1)
    await b.approve(b.status().pending[0].requestId,'1','control');await changedUntil(a,()=>!!a.status().viewing);const old=a.status().viewing!.sessionId
    await expect(b.request(aid.id,'control')).rejects.toThrow();await a.stop();await changedUntil(b,()=>!b.status().hosting)
    await b.request(aid.id,'control');await changedUntil(a,()=>a.status().pending.length===1);expect(nativeA.starts).toHaveLength(0)
    await a.approve(a.status().pending[0].requestId,'1','control');await changedUntil(b,()=>!!b.status().viewing)
    expect(b.status().viewing!.sessionId).not.toBe(old);expect(nativeA.starts).toHaveLength(1);expect(nativeB.capturing).toBe(false)
    await expect(a.input(old,{type:'key',code:'KeyA',down:true})).rejects.toThrow()
  })
  it('cannot revive an expired lease with a late local heartbeat before timer tick',async()=>{
    const {a,b,bid,advance,nativeB}=await pair();await a.request(bid.id,'view');await changedUntil(b,()=>b.status().pending.length===1)
    await b.approve(b.status().pending[0].requestId,'1','view');await changedUntil(a,()=>!!a.status().viewing);const id=a.status().viewing!.sessionId
    advance(5000);await expect(b.heartbeat(id)).rejects.toThrow(/expired/);expect(nativeB.capturing).toBe(false)
  })
  it('serializes native downs/ups and discards queued input after stop',async()=>{
    const {a,b,bid,nativeB}=await pair();await a.request(bid.id,'control');await changedUntil(b,()=>b.status().pending.length===1)
    await b.approve(b.status().pending[0].requestId,'1','control');await changedUntil(a,()=>!!a.status().viewing)
    const original=nativeB.input.bind(nativeB);let release!:()=>void,entered!:()=>void;const ready=new Promise<void>(r=>entered=r)
    nativeB.input=async e=>{if(e.type==='key'&&e.down){entered();await new Promise<void>(r=>release=r)}await original(e)}
    const id=a.status().viewing!.sessionId;await a.input(id,{type:'key',code:'KeyA',down:true});await ready
    await a.input(id,{type:'key',code:'KeyA',down:false});await b.stop();release();
    await changedUntil(a,()=>!a.status().viewing);expect(nativeB.inputs.filter(e=>e.type==='key')).toHaveLength(0)
  })
  it('untrust tears down capture and leaves credentials/private keys out of status',async()=>{
    const {a,b,aid,bid,nativeB}=await pair()
    await a.request(bid.id,'view');await changedUntil(b,()=>b.status().pending.length===1)
    await b.approve(b.status().pending[0].requestId,'1','view');await changedUntil(a,()=>!!a.status().viewing)
    await b.untrust(aid.id)
    expect(nativeB.capturing).toBe(false)
    expect(b.status().trusted).toHaveLength(0)
    const text=JSON.stringify(b.status());expect(text).not.toContain('privateKey');expect(text).not.toContain('token');expect(text).not.toContain('x'.repeat(48))
  })
})
