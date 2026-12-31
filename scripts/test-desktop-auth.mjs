// Run with DeepSeek Harness Electron in Node mode. DSH_TEST_ASAR points to
// resources/app.asar/dsh. The test uses a fresh loopback server and temporary
// identities, never the running Host's cookies, Remote settings or desktop.
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {randomBytes} from 'node:crypto'
import assert from 'node:assert/strict'
const req=createRequire(join(process.env.DSH_TEST_ASAR,'package.json'))
const {Context}=req('@deepseek-ai/cordis')
const {WebServer}=req('@deepseek-ai/dsh-host-webserver')
const connection=req('@deepseek-ai/dsh-client-connection')
const auth=req('@deepseek-ai/dsh-host-authentication-desktop')
const plugin=await import(pathToFileURL(join(process.env.DL_TEST_PLUGIN??process.cwd(),'dist/main.js')).href)
const ctx=new Context()
const dir=process.env.DSH_HOME=await mkdtemp(join(tmpdir(),'dl-auth-test-'))
const fibers=[]
async function mount(p,c){const fiber=ctx.plugin(p,c);fibers.push(fiber);await fiber.await();return fiber}
try {
  ctx.provide('credentials',{readRecord:async()=>undefined})
  ctx.provide('dsHarnessRemote',{registerPluginStream:()=>()=>{}})
  const target={deviceId:'desk',name:'Desk',platform:'win32',online:true}
  ctx.provide('dsHarnessRemoteClient',{
    status:()=>({mode:'local',connected:false}),
    devices:async()=>[{...target,membershipId:'private'}],
    openPluginStream:async()=>assert.fail('Discovery must not dial')
  })
  await mount(WebServer,{host:'127.0.0.1',port:0,compression:'none'})
  await mount(connection)
  const secret=randomBytes(32).toString('base64url')
  await mount(auth,{readSecret:()=>secret})
  await mount(plugin)
  const cookie='dsh-desktop-session='+secret
  const api=ctx.connection.createPeer({principal:{kind:'owner'}})
  const authHeader='Bearer '+randomBytes(32).toString('hex')
  ctx.connection.authentication.register({authenticate:({headers})=>headers.authorization===authHeader?api:undefined})
  const url='http://127.0.0.1:'+ctx.webServer.port+'/desktop-link-v1/'
  async function invoke(method,headers={cookie}){
    const res=await fetch(url+method,{
      method:'POST',headers:{'content-type':'application/json',...headers},
      body:JSON.stringify({type:'client-request',method,rpcId:'test',payload:{}})
    })
    assert.equal(res.status,200)
    return (await res.json()).result
  }
  const apiHeaders={authorization:authHeader}
  const initial=await invoke('status')
  assert.equal(initial.value.stream.available,true)
  assert.equal(initial.value.stream.listening,false)
  assert.deepEqual((await invoke('remote.devices')).value,[target])
  for(const method of ['stream.enable','remote.devices','remote.connect','direct.revoke','trust','approve','input','frame']){
    const rejection=await invoke(method,apiHeaders)
    assert.equal(rejection.ok,false)
    assert.match(rejection.error.message,/API Peer/)
  }
  const enabled=await invoke('stream.enable')
  assert.equal(enabled.ok,true,enabled.error?.message)
  assert.equal(enabled.value.stream.listening,true)
  assert.equal(enabled.value.hosting,undefined)
  assert.equal((await invoke('stream.disable',apiHeaders)).ok,false)
  assert.equal((await invoke('status')).value.stream.listening,true)
  assert.equal((await invoke('stream.disable')).value.stream.listening,false)
  console.log('PASS DSH HTTP desktop wait/cancel, no capture, separate API owner rejected')
} finally {
  for(const f of fibers.reverse())await f.dispose()
  await rm(dir,{recursive:true,force:true})
}
