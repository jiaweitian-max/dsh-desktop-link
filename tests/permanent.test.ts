import {EventEmitter} from 'node:events'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {expect,it,vi} from 'vitest'
import {DesktopRuntime} from '../src/host/runtime.js'
import {loadIdentity,trustPeer} from '../src/core/identity.js'
import {identityFingerprint} from '../src/vendor/remote-crypto/index.js'
import type {SavedGrant} from '../src/host/native-client.js'

vi.mock('../src/host/native-platform.js',()=>({
  inspectNative:async()=>({canHost:true}),nativePackageRoot:()=>'.'
}))

it('restores a scoped grant across runtime restarts without capture and discards a stale fingerprint',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'desktop-link-restart-'))
  const open:DesktopRuntime[]=[]
  try{
    const local=await loadIdentity(dir,'host')
    const {id,name,publicKey}=await loadIdentity(join(dir,'fixture'),'peer')
    await trustPeer(dir,{id,name,publicKey})
    const saved:SavedGrant={directId:randomUUID(),remoteId:'remote-device',peerId:id,
      peerFingerprint:identityFingerprint(publicKey),control:true,source:{id:'1',name:'Test',width:1280,height:800}}
    let record:SavedGrant|null=saved
    const start=vi.fn(async()=>{}),sources=vi.fn(async()=>[saved.source])
    const boot=async()=>{
      const native=Object.assign(new EventEmitter(),{
        status:async()=>({platform:'win32',screenRecording:true,accessibility:true,capturing:false,directAccess:true,permanentAccess:true}),
        restore:async(owner:string)=>owner===identityFingerprint(local.publicKey)?record:null,
        forget:async(owner?:string)=>{if(owner===identityFingerprint(local.publicKey))record=null},
        sources,start,stop:async()=>{},input:async()=>{},close:async()=>{}
      })
      const runtime=new DesktopRuntime({directory:dir,name:'host',native,readSettings:async()=>undefined,saveSettings:async()=>{}})
      open.push(runtime)
      await runtime.initialize()
      runtime.setStreamProvider(true)
      return runtime
    }
    const before=await boot()
    expect(before.status().direct).toMatchObject({peerId:id,mode:'control',expiresAt:null})
    expect(JSON.stringify(before.status())).not.toContain(saved.directId)
    before.setStreamProvider(false)
    await before.close()
    const after=await boot()
    expect(after.status().direct).toEqual({peerId:id,mode:'control',source:saved.source,expiresAt:null})
    expect(after.status().hosting).toBeUndefined()
    await after.revokeDirect()
    await after.close()
    expect(record).toBeNull()
    const revoked=await boot()
    expect(revoked.status().direct).toBeUndefined()
    await revoked.close()
    record={...saved,peerFingerprint:'F'.repeat(64)}
    const stale=await boot()
    expect(stale.status().direct).toBeUndefined()
    expect(record).toBeNull()
    expect(start).not.toHaveBeenCalled()
    expect(sources).not.toHaveBeenCalled()
  }finally{
    for(const runtime of open)await runtime.close()
    await rm(dir,{recursive:true,force:true})
  }
},20000)
