// Offline compatibility test for the 0.6.13 bundle. No live profiles, network,
// real input, display capture or credentials. Only fixtures replace the network,
// Cordis loader and attended OS backend. Test hooks never enter the plugin.
import {registerHooks} from 'node:module'
import {pathToFileURL} from 'node:url'
import {join,resolve} from 'node:path'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {setTimeout as sleep} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {Readable} from 'node:stream'
import {randomBytes} from 'node:crypto'

const target=pathToFileURL(resolve(process.argv[2],'dist/index.js')).href
const desktop=await import(pathToFileURL(resolve(process.argv[3]??'.','dist/main.js')).href)
const hooks=registerHooks({load(url,ctx,next){
  const result=next(url,ctx)
  if(url===target)result.source=result.source+'\nexport {RemoteRpcCatalog as Catalog, RemoteRpcPolicy as Policy, PluginStreamPeer as Peer};'
  return result
}})
const {Catalog,Policy,Peer,ClientModeRuntime,HostPluginRuntime}=await import(target)
hooks.deregister()
const dir=await mkdtemp(join(tmpdir(),'desktop-link-offline-'))
process.env.DSH_HOME=dir
const clean=[]
const endpoint='dsh-desktop-link/desktopV1'
const grant={packageName:desktop.name,endpoints:['stream '+endpoint]}
const effect=fn=>{const dispose=fn();if(dispose)clean.push(dispose);return dispose}
const fiber={uid:1,state:2,effect}
const catalog=new Catalog({registry:new Map([[1,{fibers:[fiber]}]]),get:()=>({locate:f=>f===fiber?'desktop-link':null,resolve:()=>({options:{name:desktop.name}})})})
let policy=new Policy([],[],catalog),listeners=new Set(),chunks=0,generation=0,backgroundDials=0
const peer=new Peer(catalog,()=>policy,'host-id','client-id',async data=>{
  if(data.op==='data')chunks++
  for(const listener of listeners) listener({event:'plugin.stream.frame',data})
},()=>true)
const remote={target:{deviceId:'host-id',name:'Host'},features:{pluginStream:true},client:{
  rpc:async(method,data)=>{assert.equal(method,'plugin.stream');return peer.call(data)},
  onEvent:listener=>{listeners.add(listener);return()=>listeners.delete(listener)},
  onClose:()=>()=>{},getStats:()=>({mode:'P2P',connected:true}),close:async()=>{}
}}
const workstation={deviceId:'host-id',name:'Office',platform:'darwin',membershipId:'private'}
let present=true
const service=Object.assign(Object.create(ClientModeRuntime.prototype),{
  config:{serverUrl:'https://fixture.invalid'},gatewaySwitch:{status:()=>service.connected?{mode:'remote',target:service.connected.target}:{mode:'local'}},
  connected:remote,attentionFollow:{snapshot:()=>undefined},
  sessionLifetime:new AbortController(),remoteLifetime:new AbortController(),peerSlots:new Map([['host-id',{remote}]]),
  remoteLeases:new Map([[remote,{ui:true,borrow:0,tools:0}]]),identity:{deviceId:'client-id'},ensureIdentity:async()=>{},
  server:{
    async *devicePages(){yield [workstation,{...workstation,name:'Offline',deviceId:'offline'}]},
    presenceFor:async id=>({online:present&&id==='host-id'}),
    agentShares:async()=>[{hostDeviceId:'share-only',hostName:'Agent share'}],
    discoverShareGateway:async()=>true
  },
  connection:{
    authorizeHostPeer:async()=>{},
    connect:async(id,signal,options)=>{
      assert.equal(id,'host-id');assert.equal(options?.background,true);signal.throwIfAborted()
      backgroundDials++
      return remote
    }
  },
  handleControl:async()=>{throw Error('Unexpected preview fallback')}
})
const hostService=Object.assign(Object.create(HostPluginRuntime.prototype),{rpcCatalog:catalog})
async function install(host){
  process.env.DSH_PROFILE_DIR=join(dir,host?'b':'a')
  let runtime,route
  const browserPeer={}
  let admitted=browserPeer, cookie, authentication
  if(process.argv[4]){
    const provider=await import(pathToFileURL(resolve(process.argv[4])).href)
    const secret=randomBytes(32).toString('base64url')
    cookie='dsh-desktop-session='+secret
    provider.apply({connection:{createPeer:({principal})=>({principal}),authentication:{register:verifier=>{
      authentication={authenticate:req=>({peer:verifier.authenticate(req)})}
    }}}},{readSecret:()=>secret})
    admitted=authentication.authenticate({headers:{cookie}}).peer
    assert(admitted&&admitted!==browserPeer)
  }
  const ctx={fiber,effect,'connection:authentication':authentication,connection:{browserPeer,authentication,admit:()=>({peer:admitted})},
    credentials:{readRecord:async()=>undefined,modifyRecord:async()=>assert.fail('credential write')},
    webServer:{register:r=>{route=r}},provide:(_,v)=>{runtime=v},
    ...(host?{dsHarnessRemote:hostService}:{dsHarnessRemoteClient:service}),
    inject:(deps,cb)=>{if(deps.every(key=>key in ctx))return cb(ctx)}
  }
  await desktop.apply(ctx)
  const backend=runtime.backend
  const inputs=[]
  let active=false
  let stored
  const starts=[]
  let clock=Date.now()
  runtime.now=()=>clock
  Object.assign(backend,{
    sources:async()=>[{id:'1',name:'Mock display',width:1280,height:800}],
    status:async()=>({directAccess:true,permanentAccess:true}),
    restore:async owner=>stored?.owner===owner?stored.value:null,
    forget:async owner=>{if(owner&&stored?.owner===owner)stored=undefined},
    start:async(source,control,peer,direct)=>{
      if(direct?.permanent){
        if(direct.resume)assert.equal(stored?.value.directId,direct.directId)
        else stored={owner:direct.owner,value:{directId:direct.directId,remoteId:direct.remoteId,peerId:direct.peerId,peerFingerprint:peer.fingerprint,source:direct.source,control}}
      }
      starts.push({source,control,peer,direct});active=true
    },input:async e=>{assert(active);inputs.push(e)},
    stop:async()=>{active=false},close:async()=>{}
  })
  const rpc=async(method,payload={})=>{
    const req=Readable.from([Buffer.from(JSON.stringify({type:'client-request',rpcId:'fixture',method,payload}))])
    Object.assign(req,{method:'POST',url:'/desktop-link-v1/'+method,headers:{'content-type':'application/json',cookie}})
    let result
    assert.equal(route.auth,'required')
    await route.handler(req,{writeHead:s=>assert.equal(s,200),end:s=>{result=JSON.parse(s).result}},admitted)
    if(!result.ok)throw Error(result.error.message)
    return result.value
  }
  return {rpc,status:()=>runtime.status(),backend,inputs,active:()=>active,starts,runtime,advance:ms=>{clock+=ms}}
}
async function until(check){
  for(let i=0;i<300;i++){if(check())return;await sleep(10)}
  throw Error('Timed out: '+check)
}
try{
  service.recoveryGeneration=generation
  const a=await install(false),b=await install(true)
  assert.equal(catalog.streamOwner(endpoint),desktop.name)
  assert.equal(a.status().remote.connected,true)
  assert.equal(b.status().stream.available,true)
  await b.rpc('stream.enable')
  await assert.rejects(a.rpc('remote.connect'),/数据流/)
  assert.equal(b.status().stream.listening,true)
  policy=new Policy([],[grant],catalog)
  await b.rpc('stream.disable')
  await assert.rejects(a.rpc('remote.connect'),/数据流/)
  assert.equal(b.active(),false)
  console.log('PASS registered owner, actual Remote status, grant denied and local listener off')
  async function connect(){
    await b.rpc('stream.enable')
    await a.rpc('remote.connect')
    await until(()=>b.status().connected)
    assert.equal(b.status().endpoint.enabled,false)
    assert.equal(a.status().remote.transport,'P2P')
  }
  await connect()
  const [aid,bid]=[a,b].map(x=>x.status().identity)
  assert.equal(a.status().devices[0].trusted,false)
  await a.rpc('trust',{peerId:bid.id,publicKey:bid.publicKey})
  await assert.rejects(a.rpc('request',{peerId:bid.id,mode:'control'}))
  await b.rpc('trust',{peerId:aid.id,publicKey:aid.publicKey})
  await until(()=>a.status().stream.ready&&b.status().stream.ready)
  assert.equal(b.active(),false)
  const grantSession=async(viewer,host,mode)=>{
    await viewer.rpc('request',{peerId:host.status().identity.id,mode})
    await until(()=>host.status().pending.length===1)
    assert.equal(host.active(),false)
    await host.rpc('approve',{requestId:host.status().pending[0].requestId,sourceId:'1',mode})
    await until(()=>viewer.status().viewing)
    return viewer.status().viewing.sessionId
  }
  const sessionId=await grantSession(a,b,'control')
  const jpeg=Buffer.concat([Buffer.from([255,216]),randomBytes(240000),Buffer.from([255,217])])
  b.backend.emit('frame',{sequence:1,width:1280,height:800,mime:'image/jpeg',base64:jpeg.toString('base64')})
  await until(()=>a.status().frame)
  assert.equal((await a.rpc('frame',{sessionId})).base64,jpeg.toString('base64'))
  assert(chunks>10)
  const events=[{type:'move',x:.1,y:.2},...[true,false].map(down=>({type:'button',button:'left',x:.2,y:.3,down})),{type:'scroll',dx:0,dy:1,x:.2,y:.3},...[true,false].map(down=>({type:'key',code:'KeyA',down}))]
  await a.rpc('heartbeat',{sessionId})
  for(const event of events)await a.rpc('input',{sessionId,event})
  await until(()=>b.inputs.length===events.length+1)
  assert.deepEqual(b.inputs,[{type:'heartbeat'},...events])
  console.log('PASS two pins, encrypted fragmented frame, heartbeat, move, click, scroll, key down/up')
  await a.rpc('stop')
  await until(()=>!b.active())
  const second=await grantSession(b,a,'view')
  await assert.rejects(b.rpc('input',{sessionId:second,event:events[0]}))
  service.recoveryGeneration=++generation
  await until(()=>!a.status().connected&&!b.status().connected&&!a.active())
  assert.equal(service.remoteLeases.get(remote).borrow,0)
  console.log('PASS reverse view, input rejection, recovery generation change and lease release')
  await connect()
  await until(()=>a.status().stream.ready&&b.status().stream.ready)
  await grantSession(a,b,'control')
  policy=new Policy([],[],catalog)
  catalog.revalidateStreams();
  await until(()=>!b.active()&&!a.status().viewing)
  assert.equal(service.remoteLeases.get(remote).borrow,0)
  assert.equal(listeners.size,0)
  console.log('PASS reconnect, Remote grant revocation, no retained desktop authority')
  policy=new Policy([],[grant],catalog)
  await connect()
  await until(()=>a.status().stream.ready&&b.status().stream.ready)
  const third=await grantSession(a,b,'control')
  await assert.rejects(a.rpc('input',{sessionId:third,event:events[0]}),/画面/)
  await until(()=>!b.active())
  remote.target.deviceId='changed'
  await until(()=>!a.status().connected&&!b.status().connected)
  assert.equal(service.remoteLeases.get(remote).borrow,0)
  console.log('PASS no blind input before first frame, target switch closes both ends')
  assert.equal(backgroundDials,0)
  remote.target.deviceId='host-id'
  service.connected=undefined
  service.peerSlots.clear()
  service.remoteLeases.clear()
  assert.deepEqual(await a.rpc('remote.devices'),[
    {deviceId:'host-id',name:'Office',platform:'darwin',online:true},
    {deviceId:'offline',name:'Offline',platform:'darwin',online:false}
  ])
  const pick=()=>a.rpc('remote.connect',{deviceId:'host-id'})
  await assert.rejects(a.rpc('remote.connect',{deviceId:'share-only'}),/未授权/)
  present=false
  await assert.rejects(pick(),/离线/)
  assert.equal(backgroundDials,0)
  present=true
  await b.rpc('stream.enable')
  await pick()
  await until(()=>a.status().stream.ready&&b.status().stream.ready)
  assert.equal(service.connected,undefined)
  assert.equal(a.status().remote.connected,false)
  assert.equal(backgroundDials,1)
  assert.equal(service.remoteLeases.get(remote).borrow,1)
  const active=await grantSession(a,b,'view')
  assert(active)
  await a.rpc('disconnect')
  await until(()=>!b.status().connected&&!b.active())
  assert.equal(service.remoteLeases.get(remote).borrow,0)
  const other={...remote,target:{deviceId:'other',name:'Unrelated'},features:{pluginStream:false}}
  service.connected=other
  await b.rpc('stream.enable')
  await pick()
  await until(()=>a.status().stream.ready&&b.status().stream.ready)
  assert.equal(service.connected,other)
  assert.equal(a.status().remote.targetId,'other')
  assert.equal(backgroundDials,1)
  policy=new Policy([],[],catalog)
  catalog.revalidateStreams()
  await until(()=>!a.status().connected&&!b.status().connected)
  assert.equal(service.remoteLeases.get(remote).borrow,0)
  assert.equal(service.connected,other)
  console.log('PASS Remote directory, offline and share filters, background dial, pool reuse and workspace preservation')
  policy=new Policy([],[grant],catalog)
  const direct=mode=>a.rpc('remote.connect',{deviceId:'host-id',mode})
  async function enroll(mode,remember=true){
    await b.rpc('stream.enable')
    await direct(mode)
    await until(()=>b.status().pending.length===1)
    assert.equal(b.active(),false)
    await b.rpc('sources')
    assert.equal(b.status().canRemember,true)
    await b.rpc('approve',{requestId:b.status().pending[0].requestId,sourceId:'1',mode,remember})
    await until(()=>a.status().viewing)
    assert.equal(b.status().direct.mode,mode)
    const native=b.starts.at(-1).direct
    assert.equal(native.remoteId,'client-id')
    assert.equal(native.resume,false)
    assert(!JSON.stringify(b.status()).includes(native.directId))
    await detach()
    return native
  }
  async function detach(){
    await a.rpc('disconnect')
    await until(()=>!b.status().connected&&!b.active()&&!b.runtime.stopTask)
  }
  await b.rpc('stream.enable')
  await direct('view')
  await until(()=>b.status().pending.length===1)
  const supportsDirect=b.backend.status
  b.backend.status=async()=>({})
  await b.rpc('sources')
  assert.equal(b.status().canRemember,false)
  await assert.rejects(b.rpc('approve',{requestId:b.status().pending[0].requestId,sourceId:'1',mode:'view',remember:true}),/原生组件/)
  assert(!b.active())
  await detach()
  b.backend.status=supportsDirect
  const first=await enroll('view')
  let refused=false
  await b.runtime.acceptStream({close(){refused=true}},'different-device')
  assert(refused&&!b.active())
  await direct('control')
  await until(()=>!a.status().requesting)
  assert(!b.active()&&!a.status().viewing)
  await a.rpc('request',{peerId:bid.id,mode:'view'})
  await until(()=>a.status().viewing)
  assert.deepEqual(b.starts.at(-1).direct,{...first,resume:true})
  await b.rpc('direct.revoke')
  await until(()=>!a.status().connected&&!b.active())
  assert(!b.status().direct)
  await assert.rejects(pick(),/数据流/)
  const secondGrant=await enroll('control')
  await direct('control')
  await until(()=>a.status().viewing)
  assert.deepEqual(b.starts.at(-1).direct,{...secondGrant,resume:true})
  assert.equal(b.status().hosting.direct,true)
  // Host panel is closed. Only the encrypted viewer heartbeat renews the native lease.
  for(let i=0;i<3;i++){
    const count=b.inputs.length
    b.advance(2500)
    await b.runtime.tick()
    await a.rpc('heartbeat',{sessionId:a.status().viewing.sessionId})
    await until(()=>b.inputs.length===count+1)
    assert(b.active())
  }
  b.backend.emit('stopped','local_stop')
  await until(()=>!a.status().viewing&&!b.active())
  assert(!b.status().direct)
  await detach()
  await enroll('view')
  b.advance(8*3600000)
  await assert.rejects(pick(),/数据流/)
  await until(()=>!b.status().direct)
  const permanent=await enroll('view','permanent')
  assert.equal(b.status().direct.expiresAt,null)
  assert.equal(permanent.permanent,true)
  b.advance(365*86400000)
  b.runtime.setStreamProvider(false)
  await until(()=>!b.runtime.stopTask)
  b.runtime.direct=undefined
  b.runtime.directSupported=undefined
  await b.runtime.restorePermanent()
  b.runtime.setStreamProvider(true)
  assert.equal(b.status().direct.mode,'view')
  assert.equal(b.status().direct.expiresAt,null)
  assert(!b.active())
  await direct('control')
  await until(()=>!a.status().requesting)
  assert(!b.active()&&!a.status().viewing)
  await detach()
  await direct('view')
  await until(()=>a.status().viewing)
  assert.deepEqual(b.starts.at(-1).direct,{...permanent,resume:true})
  await detach()
  const forget=b.backend.forget
  b.backend.forget=async()=>{throw Error('Store unavailable')}
  await assert.rejects(b.rpc('direct.revoke'),/永久授权/)
  assert(!b.status().direct&&b.status().revokeFailed)
  b.backend.forget=forget
  await b.rpc('direct.revoke')
  await b.runtime.restorePermanent()
  assert(!b.status().direct&&!b.status().revokeFailed)
  await enroll('control','permanent')
  await direct('control')
  await until(()=>a.status().viewing)
  b.backend.emit('stopped','local_stop')
  await until(()=>!a.status().viewing&&!b.active()&&!b.runtime.revoking)
  await detach()
  await b.runtime.restorePermanent()
  assert(!b.status().direct)
  console.log('PASS permanent view/control, grant reload after one year, revoke retry, emergency stop')
  await enroll('view','permanent')
  await b.rpc('untrust',{peerId:aid.id})
  assert(!b.status().direct)
  await assert.rejects(pick(),/数据流/)
  console.log('PASS device-bound direct reconnect, view-only ceiling, revoke, emergency stop, expiry, untrust')
}finally{
  peer.closeAll()
  for(const dispose of clean.reverse())await dispose()
  await rm(dir,{recursive:true,force:true})
}
