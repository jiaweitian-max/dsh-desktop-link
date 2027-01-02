import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { access } from 'node:fs/promises'
import { EventEmitter } from 'node:events'
import { z } from 'zod'
import { helperPath, windowsRuntime, nativePackageRoot } from './native-platform.js'
import { remoteIdSchema } from './remote-adapter.js'
import { idSchema,sourceSchema,validateInputEvent, MAX_FRAME_BYTES, type InputEvent } from '../core/protocol.js'
const frameSchema = z.object({ sequence: z.number().int().nonnegative(), width: z.number().int().positive().max(8192), height: z.number().int().positive().max(8192), mime: z.literal('image/jpeg'), base64: z.string().max(Math.ceil(2*1024*1024/3)*4) }).strict()
export type NativeFrame = z.infer<typeof frameSchema>
export interface CaptureSource { id: string; name: string; width: number; height: number }
export interface DirectAccess { directId:string; remoteId:string; resume:boolean; permanent?:true; owner?:string; peerId?:string; source?:CaptureSource }
const savedGrant=z.object({
  directId:z.string().uuid(),remoteId:remoteIdSchema,peerId:idSchema,peerFingerprint:z.string().regex(/^[A-F0-9]{64}$/),
  source:sourceSchema,control:z.boolean()
}).strict()
export type SavedGrant=z.infer<typeof savedGrant>
export interface NativeBackend {
  on(event:'frame', listener:(frame:NativeFrame)=>void):this
  on(event:'stopped', listener:(reason:string)=>void):this
  on(event:'error', listener:(error:Error)=>void):this
  status():Promise<{platform:string;screenRecording:boolean;accessibility:boolean;capturing:boolean;directAccess?:boolean;permanentAccess?:boolean}>
  sources():Promise<CaptureSource[]>
  start(sourceId:string,control:boolean,peer?:{name:string;fingerprint:string},direct?:DirectAccess):Promise<void>
  restore?(owner:string):Promise<SavedGrant|null>
  forget?(owner?:string):Promise<void>
  input(event:InputEvent):Promise<void>
  stop():Promise<void>
  close():Promise<void>
}
export class NativeClient extends EventEmitter implements NativeBackend {
  private child?:ChildProcessWithoutNullStreams
  private requests = new Map<string,{resolve:(v:any)=>void;reject:(e:Error)=>void;timer:NodeJS.Timeout}>()
  private serial=0
  private stdout = ''
  private closed=false
  constructor(private binary=helperPath(nativePackageRoot(import.meta.url))){super()}
  private async ensure():Promise<ChildProcessWithoutNullStreams> {
    if(this.closed) throw new Error('Native helper is closed')
    if(this.child) return this.child
    if(!this.binary) throw new Error('当前系统或架构没有原生被控后端；仍可请求观看其他电脑。')
    await access(this.binary).catch(()=>{throw new Error('缺少原生组件，请安装完整预编译测试包；源码包不能直接共享桌面。')})
    if(this.closed)throw new Error('Native helper is closed')
    if(this.child)return this.child
    const command=process.platform==='win32'?await windowsRuntime():this.binary
    if(!command)throw new Error('缺少 .NET 8 Windows Desktop x64 运行时；不会自动安装或提权。')
    if(this.closed)throw new Error('Native helper is closed')
    if(this.child)return this.child
    const args=process.platform==='win32'?[this.binary]:[]
    const child=spawn(command,args,{stdio:['pipe','pipe','pipe'],windowsHide:true})
    this.child=child
    child.stdout.setEncoding('utf8')
    child.stdout.on('data',chunk=>{
      this.stdout+=chunk
      if(Buffer.byteLength(this.stdout)>4*1024*1024){this.fail(new Error('Native output exceeded its bound'));return}
      let newline:number
      while((newline=this.stdout.indexOf('\n'))>=0){const line=this.stdout.slice(0,newline);this.stdout=this.stdout.slice(newline+1);if(line)this.receive(line)}
    })
    child.stderr.on('data',()=>{/* Never forward potentially sensitive native diagnostics. */})
    child.stdin.on('error',()=>this.fail(new Error('Native helper input closed')))
    child.on('error',()=>this.fail(new Error('Native helper failed to start')))
    child.on('exit',()=>{
      if(this.child===child){this.child=undefined;this.stdout='';this.rejectAll(new Error('Native helper exited'));this.emit('stopped','native-exited')}
    })
    return child
  }
  private receive(line:string):void {
    try {
      const v=JSON.parse(line)
      if(v.event==='frame'){
        const frame=frameSchema.parse(v.data)
        if(!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(frame.base64))throw new Error('Malformed JPEG encoding')
        const bytes=Buffer.from(frame.base64,'base64')
        if(bytes.length>MAX_FRAME_BYTES||bytes.length<4||bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217)throw new Error('Malformed JPEG')
        this.emit('frame',frame);return
      }
      if(v.event==='stopped'){this.emit('stopped',typeof v.data?.reason==='string'?v.data.reason:'native-stopped');return}
      if(typeof v.id!=='string'||typeof v.ok!=='boolean')throw new Error('Malformed native response')
      const pending=this.requests.get(v.id);if(!pending)return
      this.requests.delete(v.id);clearTimeout(pending.timer)
      if(v.ok)pending.resolve(v.value)
      else pending.reject(new Error(typeof v.error?.message==='string'?v.error.message.slice(0,300):'Native operation rejected'))
    }catch{this.fail(new Error('Invalid native output'))}
  }
  private rejectAll(error:Error):void{for(const p of this.requests.values()){clearTimeout(p.timer);p.reject(error)}this.requests.clear()}
  private terminateChild():void{
    const child=this.child;if(!child)return
    // On Windows SIGTERM means forced termination. EOF lets the helper revoke
    // and release first; forced termination is only the bounded crash fallback.
    if(process.platform==='win32'){child.stdin.end();const timer=setTimeout(()=>{if(child.exitCode===null)child.kill()},3500);timer.unref();child.once('exit',()=>clearTimeout(timer))}
    else child.kill('SIGTERM')
  }
  private fail(error:Error):void{this.rejectAll(error);this.terminateChild();this.emit('error',error)}
  private async call(method:string,params:object={}):Promise<any>{
    if(this.requests.size>=64)throw new Error('Too many native requests')
    const child=await this.ensure(), id=String(++this.serial)
    if(this.requests.size>=64)throw new Error('Too many native requests')
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{this.requests.delete(id);reject(new Error(`Native ${method} timed out`));if(method!=='status'&&method!=='sources')this.fail(new Error('Native operation timed out'))},method==='start'?120000:10000)
      this.requests.set(id,{resolve,reject,timer})
      child.stdin.write(JSON.stringify({id,method,params})+'\n',error=>{if(error){clearTimeout(timer);this.requests.delete(id);reject(new Error('Native input unavailable'))}})
    })
  }
  async status(){return z.object({platform:z.string(),screenRecording:z.boolean(),accessibility:z.boolean(),capturing:z.boolean(),directAccess:z.boolean().optional(),permanentAccess:z.boolean().optional()}).passthrough().parse(await this.call('status'))}
  async sources():Promise<CaptureSource[]>{return z.array(z.object({id:z.string(),name:z.string(),width:z.number().positive(),height:z.number().positive()}).strict()).max(32).parse(await this.call('sources'))}
  async start(sourceId:string,control:boolean,peer?:{name:string;fingerprint:string},direct?:DirectAccess):Promise<void>{await this.call('start',{displayId:sourceId,control,fps:8,maxWidth:1280,...direct,...(peer?{peerName:peer.name,peerFingerprint:peer.fingerprint}:{})})}
  async restore(owner:string){return savedGrant.nullable().parse(await this.call('restore',{owner}))}
  async forget(owner?:string){
    if(owner)await this.call('forget',{owner})
    else if(this.child)await this.call('forget').catch(()=>this.terminateChild())
  }
  async input(event:InputEvent):Promise<void>{await this.call('input',validateInputEvent(event))}
  async stop():Promise<void>{if(this.child){await this.call('releaseAll').catch(()=>undefined);await this.call('stop').catch(()=>this.terminateChild())}}
  async close():Promise<void>{
    if(this.closed)return
    await this.stop()
    const child=this.child
    if(child){await this.call('shutdown').catch(()=>undefined);child.stdin.end();if(child.exitCode===null){await new Promise<void>(resolve=>{const t=setTimeout(()=>{child.kill('SIGTERM');resolve()},3500);child.once('exit',()=>{clearTimeout(t);resolve()})})}}
    this.closed=true;this.rejectAll(new Error('Native helper disposed'));this.removeAllListeners()
  }
}
