import { homedir, hostname } from 'node:os'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { z } from 'zod'
import { STREAM_ENDPOINT, type PluginStream } from './stream.js'
import { remoteIdSchema, type RemoteControl } from './remote-adapter.js'
import { DesktopRuntime, type ServerSettings } from './runtime.js'
import { validateInputEvent } from '../core/protocol.js'
export const name='dsh-desktop-link'
// Cordis checks access to connection.authentication in the calling fiber.
export const inject=['connection','connection:authentication','credentials','webServer']
const credentialsKey='dsh-desktop-link/relay'
const empty=z.object({}).strict()
const text=z.string().min(1).max(128)
const localActions=new Set(['configure','trust','untrust','connect','disconnect','request','approve','deny','sources','nativeStatus','heartbeat','input','input.release','frame','endpoint.enable','endpoint.disable','stream.enable','stream.disable','direct.revoke','remote.devices','remote.connect','remote.preview'])
const viewerLocale=z.enum(['zh','en']).optional()
// Electron's desktop provider owns a distinct Peer. Re-check only its cookie
// through DSH's verifier. A bearer token, owner role, or a cookie name alone
// must never grant the same authority to a bridged/API peer.
export function localDesktopPeer(connection:any,peer:any,headers:{cookie?:string}):boolean {
  if(!peer||peer.signal?.aborted)return false
  if(peer===connection.browserPeer)return true
  return verifiedDesktopPeer(connection,peer,headers)
}
function verifiedDesktopPeer(connection:any,peer:any,headers:{cookie?:string}):boolean {
  if(!peer||peer.signal?.aborted)return false
  if(peer.principal?.kind!=='owner'||typeof headers.cookie!=='string')return false
  const desktop=headers.cookie.split(';').filter(part=>/^\s*dsh-desktop-session\s*=/.test(part))
  if(desktop.length!==1)return false
  try {
    const result=connection.authentication?.authenticate({headers:{cookie:desktop[0].trim()}})
    return result?.peer===peer
  }catch{return false}
}
export async function apply(ctx:any):Promise<void>{
  await new Promise<void>((resolve,reject)=>ctx.inject(inject,async(owned:any)=>{try{await install(owned,ctx);resolve()}catch(error){reject(error)}}))
}
async function install(ctx:any,owner:any):Promise<void>{
  const connection=ctx.connection,credentials=ctx.credentials
  const directory=join(process.env.DSH_HOME??join(homedir(),'.dsh'),'dsh-desktop-link',createHash('sha256').update(process.env.DSH_PROFILE_DIR??'default').digest('hex').slice(0,16))
  const settings=z.object({url:z.string(),token:z.string()}).strict()
  let remote:RemoteControl|undefined
  ctx.inject(['dsHarnessRemoteClient'],(owned:any)=>{
    const service=owned.dsHarnessRemoteClient
    if(!service)return
    const adapter:RemoteControl={
      status:()=>service.status(),
      ...(typeof service.devices==='function'?{devices:(signal:AbortSignal)=>service.devices(signal)}:{}),
      handleControl:(endpoint,payload,signal)=>service.handleControl(endpoint,payload,signal),
      ...(typeof service.openPluginStream==='function'?{
        openDesktopStream:(deviceId:string,signal:AbortSignal)=>service.openPluginStream(owned,deviceId,name,STREAM_ENDPOINT,signal)
      }:{})
    }
    remote=adapter
    return()=>{if(remote===adapter)remote=undefined}
  })
  const runtime=new DesktopRuntime({directory,name:hostname().slice(0,128),readRemote:()=>remote,
    readSettings:async()=>{const r=await credentials.readRecord(credentialsKey);return r?.kind==='grant'?settings.parse(r.payload):undefined},
    saveSettings:async(s:ServerSettings)=>{await credentials.modifyRecord(credentialsKey,()=>({kind:'grant',payload:s}))}})
  // Dispose even if later route registration fails. Never auto-connect or auto-share.
  ctx.effect(()=>()=>runtime.close(),'desktop-link: runtime')
  await runtime.initialize()
  ctx.provide('desktopLink',runtime)
  ctx.inject(['dsHarnessRemote'],(owned:any)=>{
    const host=owned.dsHarnessRemote
    if(typeof host?.registerPluginStream!=='function')return
    try {
      // Remote resolves the package name from the original loader fiber.
      const unregister=host.registerPluginStream(owner,STREAM_ENDPOINT,(stream:PluginStream,peerDeviceId:string)=>runtime.acceptStream(stream,remoteIdSchema.safeParse(peerDeviceId).data))
      runtime.setStreamProvider(true)
      return()=>{runtime.setStreamProvider(false);unregister()}
    } catch {runtime.setStreamProvider(false)}
  })
  const handler=async(endpoint:string,payload:unknown,signal:AbortSignal,local:boolean,native:boolean)=>{
    try{
      signal.throwIfAborted()
      if(localActions.has(endpoint)&&!local)throw new Error('此操作仅允许本机 DSH 桌面或浏览器用户执行；不能由 API Peer 或远程桥接授权。')
      switch(endpoint){
        case 'status':empty.parse(payload);return {ok:true,value:runtime.status()}
        case 'frame':{const p=z.object({sessionId:text,sequence:z.number().int().min(-1).optional()}).strict().parse(payload);const f=runtime.frameFor(p.sessionId);return {ok:true,value:!f||f.sequence===p.sequence?null:{sequence:f.sequence,width:f.width,height:f.height,mime:'image/jpeg',base64:f.bytes.toString('base64')}}}
        case 'configure':await runtime.configure(z.object({url:z.string().max(2048),token:z.string().max(512)}).strict().parse(payload));break
        case 'endpoint.enable':empty.parse(payload);await runtime.enableLocalEndpoint();break
        case 'endpoint.disable':empty.parse(payload);await runtime.disableLocalEndpoint();break
        case 'stream.enable':empty.parse(payload);runtime.enableStreams();break
        case 'stream.disable':empty.parse(payload);await runtime.disableStreams();break
        case 'direct.revoke':empty.parse(payload);await runtime.revokeDirect();break
        case 'remote.preview':empty.parse(payload);await runtime.connectViaRemote(58901,true);break
        case 'remote.devices':empty.parse(payload);return {ok:true,value:await runtime.remoteDevices(signal)}
        case 'remote.connect':{
          const {deviceId,mode,locale}=z.object({deviceId:remoteIdSchema.optional(),mode:z.enum(['view','control']).optional(),locale:viewerLocale}).strict().parse(payload)
          await runtime.connectViaRemote(58901,false,deviceId)
          if(mode)await runtime.requestConnected(mode,signal,native?(locale??'en'):undefined)
          break
        }
        case 'connect':empty.parse(payload);await runtime.connect();break
        case 'disconnect':empty.parse(payload);await runtime.disconnect();break
        case 'trust':{const p=z.object({peerId:text,publicKey:z.string().max(64)}).strict().parse(payload);await runtime.trust(p.peerId,p.publicKey);break}
        case 'untrust':{const p=z.object({peerId:text}).strict().parse(payload);await runtime.untrust(p.peerId);break}
        case 'request':{const p=z.object({peerId:text,mode:z.enum(['view','control']),locale:viewerLocale}).strict().parse(payload);await runtime.request(p.peerId,p.mode,native?(p.locale??'en'):undefined);break}
        case 'sources':empty.parse(payload);return {ok:true,value:await runtime.sources()}
        case 'nativeStatus':empty.parse(payload);return {ok:true,value:await runtime.nativeStatus()}
        case 'approve':{const p=z.object({requestId:text,sourceId:text,mode:z.enum(['view','control']),remember:z.union([z.boolean(),z.literal('permanent')]).optional()}).strict().parse(payload);await runtime.approve(p.requestId,p.sourceId,p.mode,p.remember);break}
        case 'deny':{const p=z.object({requestId:text}).strict().parse(payload);await runtime.deny(p.requestId);break}
        case 'stop':empty.parse(payload);await runtime.stop();break
        case 'heartbeat':{const p=z.object({sessionId:text}).strict().parse(payload);await runtime.heartbeat(p.sessionId);return {ok:true,value:null}}
        case 'input':{const p=z.object({sessionId:text,event:z.unknown()}).strict().parse(payload);await runtime.input(p.sessionId,validateInputEvent(p.event));return {ok:true,value:null}}
        case 'input.release':{const p=z.object({sessionId:text}).strict().parse(payload);await runtime.releaseViewerKeys(p.sessionId);return {ok:true,value:null}}
        default:throw new Error('未知 Desktop Link 操作。')
      }
      return {ok:true,value:runtime.status()}
    }catch(error){return {ok:false,error:{code:'desktop-link/rejected',message:error instanceof z.ZodError?'请求参数不合法。':error instanceof Error?error.message.slice(0,300):'操作失败。',details:{}}}}
  }
  ctx.effect(()=>ctx.webServer.register({kind:'prefix',path:'/desktop-link-v1',auth:'required',handler:async(req:any,res:any,admittedPeer?:any)=>{
    const admission=admittedPeer===undefined?connection.admit(req):{peer:admittedPeer}
    if(!admission||admission.peer?.signal?.aborted){res.writeHead(401);res.end('unauthorized');return}
    if('rejection' in admission){res.writeHead(admission.rejection);res.end('unauthorized');return}
    const endpoint=new URL(req.url??'/','http://localhost').pathname.slice('/desktop-link-v1/'.length)
    if(req.method!=='POST'||!endpoint||endpoint.includes('/')||req.headers['content-type']?.split(';')[0]!=='application/json'){res.writeHead(404);res.end();return}
    let body:any
    try{let bytes=0;const chunks:Buffer[]=[];for await(const chunk of req){bytes+=chunk.length;if(bytes>32768)throw new Error('too large');chunks.push(Buffer.from(chunk))}body=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(body.type!=='client-request'||typeof body.rpcId!=='string'||body.rpcId.length>128||body.method!==endpoint)throw new Error('bad envelope')}
    catch{res.writeHead(400);res.end('invalid request');return}
    const abort=new AbortController();req.on('aborted',()=>abort.abort())
    const desktop=verifiedDesktopPeer(connection,admission.peer,req.headers)
    const native=desktop&&(process.platform==='darwin'||process.platform==='win32'&&process.arch==='x64')
    const result=await handler(endpoint,body.payload,abort.signal,desktop||localDesktopPeer(connection,admission.peer,req.headers),native)
    if(res.destroyed)return
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
    res.end(JSON.stringify({type:'server-response',rpcId:body.rpcId,result}))
  }}),'desktop-link: authenticated route')
  // Local UI peer-checked frame RPC; no general exact Fetch access for API peers.
  // Optional model surface contains no authority-granting operation or screen pixels.
  ctx.inject(['tools'],async(toolCtx:any)=>{
    const anchor=process.env.DSH_INSTALL_DIR
    if(!anchor)return
    const require=createRequire(join(anchor,'package.json'))
    const {defineTool}=await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-tools')).href)
    toolCtx.tools.register(defineTool({name:'desktop_link_status',description:'Read sanitized Desktop Link connectivity and sharing state; does not capture the screen, connect devices or grant viewing/control.',parameters:{},output:{schema:{type:'json'},render:(_args:any,value:any)=>[{type:'text',text:JSON.stringify(value)}]},execute:async()=>runtime.status()}))
    toolCtx.tools.register(defineTool({name:'desktop_link_stop',description:'Immediately stop this installation’s Desktop Link sharing or viewing and release input. Never grants remote access.',parameters:{},output:{schema:{type:'json'},render:(_args:any,value:any)=>[{type:'text',text:JSON.stringify(value)}]},execute:async()=>{await runtime.stop();return runtime.status()}}))
  })
}
