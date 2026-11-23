import {describe,it,expect,afterEach} from 'vitest'
import {mkdtemp,rm} from 'node:fs/promises'
import{join}from'node:path'
import{tmpdir}from'node:os'
import{EventEmitter}from'node:events'
import{DesktopRuntime}from'../src/host/runtime.js'
import{RelayClient}from'../src/core/relay-client.js'
import{generateKeyPair}from'../src/vendor/remote-crypto/index.js'
import{request}from'node:http'
import type{NativeBackend}from'../src/host/native-client.js'
import type{InputEvent}from'../src/core/protocol.js'
class Native extends EventEmitter implements NativeBackend{
  starts=0;stops=0
  async status(){return{platform:'darwin',screenRecording:false,accessibility:false,capturing:false}}
  async sources(){return[{id:'1',name:'mock',width:100,height:100}]}
  async start(){this.starts++}
  async input(_event:InputEvent){}
  async stop(){this.stops++}
  async close(){}
}
const closes:(()=>Promise<unknown>)[]=[]
afterEach(async()=>{while(closes.length)await closes.pop()!()})
function wait(runtime:DesktopRuntime,condition:()=>boolean):Promise<void>{if(condition())return Promise.resolve();return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{runtime.off('changed',listener);reject(new Error('timeout'))},4000);const listener=()=>{if(condition()){clearTimeout(timer);runtime.off('changed',listener);resolve()}};runtime.on('changed',listener)})}
async function bootstrap(port:number){return new Promise<any>((resolve,reject)=>{const req=request({hostname:'127.0.0.1',port,path:'/desktop-link/bootstrap',method:'POST',headers:{Host:`127.0.0.1:${port}`,'Content-Length':'0'}},res=>{const chunks:Buffer[]=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve(JSON.parse(Buffer.concat(chunks).toString())))});req.on('error',reject);req.end()})}
describe('Local desktop endpoint lifecycle / no Remote credentials or capture',()=>{
  it('starts only on explicit local action without persistent secret, discovers but never auto-pins; disable closes listener',async()=>{
    const directory=await mkdtemp(join(tmpdir(),'desktop-runtime-endpoint-'));closes.push(()=>rm(directory,{recursive:true,force:true}))
    let writes=0;const native=new Native(),runtime=new DesktopRuntime({directory,name:'controlled',native,readSettings:async()=>undefined,saveSettings:async()=>{writes++}});closes.push(()=>runtime.close());await runtime.initialize()
    expect(runtime.status().endpoint.enabled).toBe(false)
    await runtime.enableLocalEndpoint(0)
    const state=runtime.status(),port=state.endpoint.port
    expect(port).toBeGreaterThan(0);expect(state.connectionKind).toBe('local-endpoint');expect(native.starts).toBe(0);expect(writes).toBe(0)
    const info=await bootstrap(port)
    expect(info.device).toEqual(state.identity)
    const viewer={id:'viewer',name:'Viewer',...generateKeyPair()}
    const client=new RelayClient({url:`ws://127.0.0.1:${port}/desktop-link/v1`,token:info.token,identity:viewer,trustedPeers:()=>[],onDevices:()=>{},onPeer:()=>{},onMessage:()=>{},onDisconnect:()=>{},onError:()=>{}});closes.push(()=>client.close());await client.connect()
    await wait(runtime,()=>runtime.status().devices.length===1)
    expect(runtime.status().devices[0].trusted).toBe(false);expect(native.starts).toBe(0)
    const text=JSON.stringify(runtime.status());expect(text).not.toContain(info.token);expect(text).not.toContain('privateKey')
    await runtime.disableLocalEndpoint();expect(runtime.status().endpoint.enabled).toBe(false)
    await expect(bootstrap(port)).rejects.toThrow()
  })
})
