import { homedir, hostname } from 'node:os'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { z } from 'zod'
import { DesktopRuntime, type ServerSettings } from './runtime.js'
import { validateInputEvent } from '../core/protocol.js'
export const name='dsh-desktop-link'
export const inject=['connection','credentials','webServer']
const credentialsKey='dsh-desktop-link/relay'
const empty=z.object({}).strict()
const text=z.string().min(1).max(128)
const localActions=new Set(['configure','trust','untrust','connect','disconnect','request','approve','deny','sources','nativeStatus','heartbeat','input','frame','endpoint.enable','endpoint.disable','remote.connect'])
export async function apply(ctx:any):Promise<void>{
  await new Promise<void>((resolve,reject)=>ctx.inject(['connection','credentials','webServer'],async(owned:any)=>{try{await install(owned);resolve()}catch(error){reject(error)}}))
}
async function install(ctx:any):Promise<void>{
  const connection=ctx.connection,credentials=ctx.credentials
  const directory=join(process.env.DSH_HOME??join(homedir(),'.dsh'),'dsh-desktop-link',createHash('sha256').update(process.env.DSH_PROFILE_DIR??'default').digest('hex').slice(0,16))
  const settings=z.object({url:z.string(),token:z.string()}).strict()
  let remote:any
  ctx.inject(['dshRemoteClient'],(owned:any)=>{remote=owned.dshRemoteClient;return()=>{remote=undefined}})
  const runtime=new DesktopRuntime({directory,name:hostname().slice(0,128),readRemote:()=>remote,
    readSettings:async()=>{const r=await credentials.readRecord(credentialsKey);return r?.kind==='grant'?settings.parse(r.payload):undefined},
    saveSettings:async(s:ServerSettings)=>{await credentials.modifyRecord(credentialsKey,()=>({kind:'grant',payload:s}))}})
  // Dispose even if later route registration fails. Never auto-connect or auto-share.
  ctx.effect(()=>()=>runtime.close(),'desktop-link: runtime')
  await runtime.initialize()
  ctx.provide('desktopLink',runtime)
  const handler=async(endpoint:string,payload:unknown,signal:AbortSignal,peer:any)=>{
    try{
      signal.throwIfAborted()
      if(localActions.has(endpoint)&&peer!==connection.browserPeer)throw new Error('此操作仅允许本机浏览器用户执行；不能由 API Peer 或远程桥接授权。')
      switch(endpoint){
        case 'status':empty.parse(payload);return {ok:true,value:runtime.status()}
        case 'frame':{const p=z.object({sessionId:text,sequence:z.number().int().min(-1).optional()}).strict().parse(payload);const f=runtime.frameFor(p.sessionId);return {ok:true,value:!f||f.sequence===p.sequence?null:{sequence:f.sequence,width:f.width,height:f.height,mime:'image/jpeg',base64:f.bytes.toString('base64')}}}
        case 'configure':await runtime.configure(z.object({url:z.string().max(2048),token:z.string().max(512)}).strict().parse(payload));break
        case 'endpoint.enable':empty.parse(payload);await runtime.enableLocalEndpoint();break
        case 'endpoint.disable':empty.parse(payload);await runtime.disableLocalEndpoint();break
        case 'remote.connect':empty.parse(payload);await runtime.connectViaRemote();break
        case 'connect':empty.parse(payload);await runtime.connect();break
        case 'disconnect':empty.parse(payload);await runtime.disconnect();break
        case 'trust':{const p=z.object({peerId:text,publicKey:z.string().max(64)}).strict().parse(payload);await runtime.trust(p.peerId,p.publicKey);break}
        case 'untrust':{const p=z.object({peerId:text}).strict().parse(payload);await runtime.untrust(p.peerId);break}
        case 'request':{const p=z.object({peerId:text,mode:z.enum(['view','control'])}).strict().parse(payload);await runtime.request(p.peerId,p.mode);break}
        case 'sources':empty.parse(payload);return {ok:true,value:await runtime.sources()}
        case 'nativeStatus':empty.parse(payload);return {ok:true,value:{platform:process.platform,help:'屏幕录制与辅助功能权限会在本机确认共享之后请求；安装不自动申请。'}}
        case 'approve':{const p=z.object({requestId:text,sourceId:text,mode:z.enum(['view','control'])}).strict().parse(payload);await runtime.approve(p.requestId,p.sourceId,p.mode);break}
        case 'deny':{const p=z.object({requestId:text}).strict().parse(payload);await runtime.deny(p.requestId);break}
        case 'stop':empty.parse(payload);await runtime.stop();break
        case 'heartbeat':{const p=z.object({sessionId:text}).strict().parse(payload);await runtime.heartbeat(p.sessionId);return {ok:true,value:null}}
        case 'input':{const p=z.object({sessionId:text,event:z.unknown()}).strict().parse(payload);await runtime.input(p.sessionId,validateInputEvent(p.event));return {ok:true,value:null}}
        default:throw new Error('未知 Desktop Link 操作。')
      }
      return {ok:true,value:runtime.status()}
    }catch(error){return {ok:false,error:{code:'desktop-link/rejected',message:error instanceof z.ZodError?'请求参数不合法。':error instanceof Error?error.message.slice(0,300):'操作失败。',details:{}}}}
  }
  ctx.effect(()=>ctx.webServer.register({kind:'prefix',path:'/desktop-link-v1',handler:async(req:any,res:any)=>{
    const admission=connection.admit(req)
    if('rejection' in admission){res.writeHead(admission.rejection);res.end('unauthorized');return}
    const endpoint=new URL(req.url??'/','http://localhost').pathname.slice('/desktop-link-v1/'.length)
    if(req.method!=='POST'||!endpoint||endpoint.includes('/')||req.headers['content-type']?.split(';')[0]!=='application/json'){res.writeHead(404);res.end();return}
    let body:any
    try{let bytes=0;const chunks:Buffer[]=[];for await(const chunk of req){bytes+=chunk.length;if(bytes>32768)throw new Error('too large');chunks.push(Buffer.from(chunk))}body=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(body.type!=='client-request'||typeof body.rpcId!=='string'||body.rpcId.length>128||body.method!==endpoint)throw new Error('bad envelope')}
    catch{res.writeHead(400);res.end('invalid request');return}
    const abort=new AbortController();req.on('aborted',()=>abort.abort())
    const result=await handler(endpoint,body.payload,abort.signal,admission.peer)
    if(res.destroyed)return
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
    res.end(JSON.stringify({type:'server-response',rpcId:body.rpcId,result}))
  }}),'desktop-link: authenticated route')
  // browserPeer-checked frame RPC; no general exact Fetch access for API peers.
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
