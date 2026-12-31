import { request } from 'node:http'
import { z } from 'zod'
import { deviceDescriptorSchema, type DeviceDescriptor } from '../core/protocol.js'
export interface RemoteControl {
  openDesktopStream?(deviceId:string,signal:AbortSignal):Promise<import('./stream.js').PluginStream>
  status():Record<string,unknown>
  handleControl(endpoint:string,payload:unknown,signal:AbortSignal):Promise<any>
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
