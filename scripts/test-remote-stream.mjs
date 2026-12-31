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
let policy=new Policy([],[],catalog),listeners=new Set(),chunks=0,borrowed=0,generation=0
const peer=new Peer(catalog,()=>policy,'host-id','client-id',async data=>{
  if(data.op==='data')chunks++
  for(const listener of listeners) listener({event:'plugin.stream.frame',data})
},()=>true)
const remote={target:{deviceId:'host-id',name:'Host'},features:{pluginStream:true},client:{
  rpc:async(method,data)=>{assert.equal(method,'plugin.stream');return peer.call(data)},
  onEvent:listener=>{listeners.add(listener);return()=>listeners.delete(listener)},
  onClose:()=>()=>{},getStats:()=>({mode:'P2P'})
}}
const service=Object.assign(Object.create(ClientModeRuntime.prototype),{
  config:{serverUrl:'https://fixture.invalid'},gatewaySwitch:{status:()=>({mode:'remote',target:remote.target})},
  connected:remote,attentionFollow:{snapshot:()=>undefined},
  sessionLifetime:new AbortController(),peerSlots:new Map([['host-id',{remote}]]),
  acquireBorrowRemote:async id=>{assert.equal(id,'host-id');borrowed++;return remote},
  releaseBorrowRemote:()=>borrowed--,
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
  Object.assign(backend,{
    sources:async()=>[{id:'1',name:'Mock display',width:1280,height:800}],
    start:async()=>{active=true},input:async e=>{assert(active);inputs.push(e)},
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
  return {rpc,status:()=>runtime.status(),backend,inputs,active:()=>active}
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
  assert.equal(borrowed,0)
  console.log('PASS reverse view, input rejection, recovery generation change and lease release')
  await connect()
  await until(()=>a.status().stream.ready&&b.status().stream.ready)
  await grantSession(a,b,'control')
  policy=new Policy([],[],catalog)
  catalog.revalidateStreams();
  await until(()=>!b.active()&&!a.status().viewing)
  assert.equal(borrowed,0)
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
  assert.equal(borrowed,0)
  console.log('PASS no blind input before first frame, target switch closes both ends')
}finally{
  peer.closeAll()
  for(const dispose of clean.reverse())await dispose()
  await rm(dir,{recursive:true,force:true})
}
