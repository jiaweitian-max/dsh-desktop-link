import { request } from 'node:http'
import { z } from 'zod'
import { deviceDescriptorSchema, type DeviceDescriptor } from '../core/protocol.js'
export interface RemoteControl {
  devices?(signal:AbortSignal):Promise<unknown>
  openDesktopStream?(deviceId:string,signal:AbortSignal):Promise<import('./stream.js').PluginStream>
  status():Record<string,unknown>
  handleControl(endpoint:string,payload:unknown,signal:AbortSignal):Promise<any>
}
export const remoteIdSchema=z.string().min(1).max(256).refine(id=>id.trim()===id&&!/[\x00-\x1f\x7f]/.test(id))
const remoteDeviceSchema=z.object({
  deviceId:remoteIdSchema,name:z.string().trim().min(1).max(256),
  platform:z.string().max(64),online:z.boolean(),authorization:z.undefined().optional()
})
export type RemoteDevice=z.infer<typeof remoteDeviceSchema>

// Return only the desktop picker fields. Agent-share grants are confined to
// another plugin and must never be offered as desktop targets.
export async function discoverDevices(remote:RemoteControl,signal:AbortSignal):Promise<RemoteDevice[]> {
  if(!remote.devices||!remote.openDesktopStream)throw new Error('请启用支持设备列表和插件数据流的 DSH Remote。')
  let rows:unknown
  try {
    rows=await remote.devices(signal)
    signal.throwIfAborted()
  }catch(error){
    if(signal.aborted)throw new Error('读取 Remote 设备列表已超时或取消，请刷新重试。')
    if((error as {code?:string})?.code==='DEVICE_SCOPE_REQUIRED')throw new Error('本机 Remote 仅允许接收连接。')
    throw new Error('无法读取设备列表，请检查 DSH Remote 的登录、授权和网络后刷新。')
  }
  if(!Array.isArray(rows))throw new Error('Remote 设备列表格式异常，请检查版本。')
  const devices=new Map<string,RemoteDevice>()
  for(const row of rows){
    const parsed=remoteDeviceSchema.safeParse(row)
    if(!parsed.success)continue
    const {deviceId,name,platform,online}=parsed.data
    devices.set(deviceId,{deviceId,name,platform,online})
  }
  return [...devices.values()].sort((a,b)=>Number(b.online)-Number(a.online)||a.name.localeCompare(b.name))
}
export interface RemoteSnapshot { connected:boolean;targetId?:string;transport?:string;generation?:number;stream?:boolean;targetName?:string }
export function readRemoteSnapshot(remote:RemoteControl):RemoteSnapshot {
  let s:Record<string,unknown>
  try {s=remote.status()} catch {return {connected:false}}
  const target=s.target as {name?:string;deviceId?:string}|undefined
  const feature=(s.remoteFeatures as {pluginStream?:boolean}|undefined)?.pluginStream
  return {stream:!!remote.openDesktopStream&&feature!==false,targetName:typeof target?.name==='string'?target.name.slice(0,128):undefined,connected:typeof s.connectedTargetDeviceId==='string'&&!!s.connectedTargetDeviceId&&(!target?.deviceId||target.deviceId===s.connectedTargetDeviceId)&&s.connected===true&&s.mode==='remote'&&typeof s.recoveryGeneration==='number'&&Number.isSafeInteger(s.recoveryGeneration)&&s.recoveryGeneration>=0,targetId:typeof s.connectedTargetDeviceId==='string'?s.connectedTargetDeviceId:undefined,transport:typeof s.transport==='string'?s.transport:undefined,generation:typeof s.recoveryGeneration==='number'?s.recoveryGeneration:undefined}
}
export function sameRemote(left:RemoteSnapshot,right:RemoteSnapshot):boolean{return left.connected&&right.connected&&!!left.targetId&&left.targetId===right.targetId&&left.generation===right.generation}
export function validatePreviewUrl(value:unknown):{url:string;authority:string;port:number} {
  const url=z.string().max(512).parse(value),u=new URL(url),port=Number(u.port)
  if(u.protocol!=='http:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash||!/^dsh-[a-f0-9]{48}\.localhost$/.test(u.hostname)||!Number.isInteger(port)||port<1024||port>65535)throw new Error('Remote 返回的预览地址不符合受限本机地址格式。')
  return {url:`ws://127.0.0.1:${port}/desktop-link/v1`,authority:u.host,port}
}
const bootstrapSchema=z.object({version:z.literal(1),device:deviceDescriptorSchema,token:z.string().min(32).max(512).regex(/^[!-~]+$/)}).strict()
export async function bootstrapPreview(port:number,authority:string,signal:AbortSignal):Promise<{device:DeviceDescriptor;token:string}> {
  if(!Number.isInteger(port)||port<1024||port>65535||!new RegExp(`^dsh-[a-f0-9]{48}\\.localhost:${port}$`).test(authority))throw new Error('Invalid preview authority')
  return new Promise((resolve,reject)=>{
    const req=request({hostname:'127.0.0.1',port,path:'/desktop-link/bootstrap',method:'POST',headers:{Host:authority,'Content-Length':'0'},signal},res=>{
      const chunks:Buffer[]=[];let size=0
      if(res.statusCode!==200){res.resume();reject(new Error('Desktop Link 端点不可用。请在被控电脑开启端点，并在 Remote 允许端口 58901。'));return}
      res.on('data',chunk=>{size+=chunk.length;if(size>4096){req.destroy();reject(new Error('Desktop endpoint response too large'));return}chunks.push(Buffer.from(chunk))})
      res.on('error',()=>reject(new Error('Desktop endpoint response failed')))
      res.on('end',()=>{try{resolve(bootstrapSchema.parse(JSON.parse(Buffer.concat(chunks).toString('utf8'))))}catch{reject(new Error('Desktop endpoint identity response invalid'))}})
    })
    req.on('error',()=>reject(new Error('无法通过 Remote 转发连接桌面端点。请确认连接未中断及被控端端口已允许。')))
    req.end()
  })
}
export async function openRemoteEndpoint(remote:RemoteControl,port:number,signal:AbortSignal) {
  const before=readRemoteSnapshot(remote)
  if(!before.connected||!before.targetId)throw new Error('请先在现有 Remote 中连接目标电脑，再点击复用连接。')
  const result=await remote.handleControl('preview.open',{port},signal)
  if(result?.ok!==true)throw new Error('Remote 未允许桌面端口。请在被控电脑 Remote 设置中将 58901 加入 loopback.ports 后保存。')
  if(!sameRemote(before,readRemoteSnapshot(remote)))throw new Error('Remote 目标或连接代次已变化，请重新发起。')
  const preview=validatePreviewUrl(result.value?.url)
  const bootstrap=await bootstrapPreview(preview.port,preview.authority,signal)
  if(!sameRemote(before,readRemoteSnapshot(remote)))throw new Error('Remote 连接已变化，拒绝继续。')
  return {snapshot:before,...preview,...bootstrap}
}
