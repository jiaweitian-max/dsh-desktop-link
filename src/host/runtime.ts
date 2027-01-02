import { inspectNative, nativePackageRoot, type NativeCapability } from './native-platform.js'
import { randomUUID, randomBytes } from 'node:crypto'
import { createRelayServer } from '../server/server.js'
import { discoverDevices, openRemoteEndpoint, readRemoteSnapshot, sameRemote, type RemoteControl, type RemoteSnapshot } from './remote-adapter.js'
import { identityFingerprint } from '../vendor/remote-crypto/index.js'
import { EventEmitter } from 'node:events'
import { loadIdentity, loadTrustedPeers, trustPeer, removeTrustedPeer, type DeviceIdentity } from '../core/identity.js'
import { StreamTransport, type PluginStream } from './stream.js'
import { RelayClient, type RelayClientOptions } from '../core/relay-client.js'
import { validateControlMessage, validateInputEvent, type ControlMessage, type DeviceDescriptor, type InputEvent } from '../core/protocol.js'
import { NativeClient, type NativeBackend, type NativeFrame, type CaptureSource } from './native-client.js'
import { openNativeViewer, type ViewerFactory, type ViewerLocale, type ViewerWindow } from './viewer-window.js'

export interface ServerSettings { url:string; token:string }
interface DirectGrant {
  id:string; remoteId:string; peerId:string; peerKey:string; mode:'view'|'control'
  source:CaptureSource; expiresAt:number|null
}
interface Session { direct?:DirectGrant; peerId:string; peerKey:string; id:string; mode:'view'|'control'; source:CaptureSource; heartbeatAt:number; localAt:number }
interface Pending { peerId:string; peerKey:string; requestId:string; mode:'view'|'control'; at:number }
interface LatestFrame { bytes:Buffer;sequence:number;sessionId:string;width:number;height:number;at:number }
type Releases = Extract<InputEvent,{type:'key'|'button'}>
interface NativePresentation { session:Session; abort:AbortController; focused:boolean; window?:ViewerWindow; beating:boolean; beatAt:number; openingTimeout?:NodeJS.Timeout }
export interface RuntimeOptions {
  directory:string;name:string;native?:NativeBackend
  readSettings:()=>Promise<ServerSettings|undefined>
  saveSettings:(settings:ServerSettings)=>Promise<void>
  relayFactory?:(options:ConstructorParameters<typeof RelayClient>[0])=>RelayClient
  now?:()=>number
  readRemote?:()=>RemoteControl|undefined
  openViewer?:ViewerFactory
}
export class DesktopRuntime extends EventEmitter {
  private identity?:DeviceIdentity
  private trusted:DeviceDescriptor[]=[]
  private relay?:RelayClient|StreamTransport
  private streamProvider=false
  private listening=false
  private incomingId?:string
  private direct?:DirectGrant
  private directSupported?:boolean
  private permanentSupported=false
  private revoking?:Promise<void>
  private revokeFailed=false
  private opening?:AbortController
  private devices:DeviceDescriptor[]=[]
  private pending=new Map<string,Pending>()
  private outbound?:{peerId:string;requestId:string;mode:'view'|'control';at:number;viewerLocale?:ViewerLocale}
  private hosting?:Session
  private viewing?:Session
  private presentation?:NativePresentation
  private viewerNotice?:'inline-fallback'
  private viewerEpoch=0
  private viewerWork=Promise.resolve()
  private viewerQueued=0
  private viewerPressed=new Map<string,Releases>()
  private frame?:LatestFrame
  private sendFrame?:NativeFrame
  private frameSending=false
  private mediaAllowed=false
  private frameEpoch=0
  private lastError?:string
  private relayConnected=false
  private configuredUrl?:string
  private localEndpoint?:{port:number;server:{url:string;close:()=>Promise<void>};settings:ServerSettings}
  private remoteBinding?:{remote:RemoteControl;snapshot:RemoteSnapshot;selected?:string}
  private connectionKind:'standalone'|'local-endpoint'|'remote-preview'|'remote-stream'|'incoming-stream'='standalone'
  private transition=false
  private endpointEpoch=0
  private timer?:NodeJS.Timeout
  private disposed=false
  private approval=false
  private approvingRequestId?:string
  private stopTask?:Promise<void>
  private inputCount=0
  private inputWindow=0
  private nativeCapability?:NativeCapability
  private inputChain=Promise.resolve()
  private queuedInputs=0
  private backend:NativeBackend
  private now:()=>number
  constructor(private options:RuntimeOptions){
    super();this.backend=options.native??new NativeClient();this.now=options.now??Date.now
    this.backend.on('frame',frame=>{this.sendFrame=frame;void this.flushFrame()})
    this.backend.on('stopped',reason=>{
      if(reason==='local_stop'||reason==='revoke_failed')void this.clearDirect()
      else if(reason!=='requested'&&this.direct?.expiresAt!==null)void this.clearDirect()
      if(this.hosting)void this.stop(reason)
    })
    this.backend.on('error',error=>{if(this.direct?.expiresAt!==null)void this.clearDirect();this.lastError=error.message.slice(0,300);void this.stop('native-error')})
  }
  async initialize():Promise<void>{
    this.nativeCapability=await inspectNative(nativePackageRoot(import.meta.url))
    this.identity=await loadIdentity(this.options.directory,this.options.name)
    this.trusted=await loadTrustedPeers(this.options.directory)
    this.configuredUrl=(await this.options.readSettings())?.url
    await this.restorePermanent()
    this.timer=setInterval(()=>{void this.tick()},500);this.timer.unref()
  }
  private owner(){return identityFingerprint(this.identity!.publicKey)}
  private async detectDirect(){
    const status=await this.backend.status()
    this.directSupported=status.directAccess===true
    this.permanentSupported=!!(this.directSupported&&status.permanentAccess&&this.backend.restore&&this.backend.forget)
  }
  private async restorePermanent(){
    if(!this.backend.restore||!this.trusted.length||!this.nativeCapability?.canHost)return
    try{
      await this.detectDirect()
      if(!this.permanentSupported)return
      const saved=await this.backend.restore(this.owner())
      if(!saved||this.disposed)return
      const pinned=this.trusted.find(p=>p.id===saved.peerId&&identityFingerprint(p.publicKey)===saved.peerFingerprint)
      if(!pinned){await this.backend.forget!(this.owner());return}
      this.direct={id:saved.directId,remoteId:saved.remoteId,peerId:pinned.id,peerKey:pinned.publicKey,
        source:saved.source,mode:saved.control?'control':'view',expiresAt:null}
    }catch{
      this.revokeFailed=this.permanentSupported
      this.lastError='未能读取永久授权，直连已暂停。请检查本机组件或撤销授权。'
    }
  }
  status(){
    const identity=this.identity
    const direct=this.direct
    const session=(s:Session|undefined)=>s&&({direct:!!s.direct,peerId:s.peerId,sessionId:s.id,mode:s.mode,source:s.source})
    const remote=this.options.readRemote?.(),remoteState=remote&&readRemoteSnapshot(remote)
    const background=this.remoteBinding?.selected
    return {version:'0.3.0-preview.8',
      canAlways:!!(this.incomingId&&this.relayConnected&&this.permanentSupported),
      revokeFailed:this.revokeFailed,
      canRemember:this.incomingId&&this.relayConnected?this.directSupported:undefined,
      direct:direct&&{peerId:direct.peerId,mode:direct.mode,source:direct.source,expiresAt:direct.expiresAt},
      canDiscover:!!remote?.devices&&!!remote.openDesktopStream,
      stream:{available:this.streamProvider,listening:this.listening,ready:this.relay instanceof StreamTransport&&this.relay.ready},
      transport:background?'Remote Stream':this.remoteBinding?.snapshot.transport??(this.connectionKind==='incoming-stream'?'Remote Stream':this.connectionKind==='local-endpoint'?'Remote 端点':'Relay'),
      connectionKind:this.connectionKind,connected:this.relayConnected,configured:!!this.configuredUrl,serverUrl:this.configuredUrl,
      endpoint:{enabled:!!this.localEndpoint,port:this.localEndpoint?.port??58901},remote:remoteState??{connected:false},transitioning:this.transition,
      identity:identity&&{id:identity.id,name:identity.name,publicKey:identity.publicKey},
      devices:this.devices.map(d=>({...d,trusted:this.trusted.some(t=>t.id===d.id&&t.publicKey===d.publicKey)})),trusted:this.trusted,
      pending:[...this.pending.values()].map(p=>({peerId:p.peerId,requestId:p.requestId,mode:p.mode,expiresAt:p.at+60000})),
      requesting:this.outbound&&{peerId:this.outbound.peerId,mode:this.outbound.mode,native:!!this.outbound.viewerLocale},approving:this.approval,hosting:session(this.hosting),viewing:session(this.viewing),
      presentation:this.presentation?(this.presentation.window?'native':'opening'):this.viewing?'inline':undefined,viewerNotice:this.viewerNotice,
      frame:this.frame&&{sequence:this.frame.sequence,width:this.frame.width,height:this.frame.height,sessionId:this.frame.sessionId,at:this.frame.at},
      error:this.lastError,platform:process.platform,nativePlatform:this.nativeCapability?.minimumOS,native:this.nativeCapability,p2p:false}
  }
  async configure(settings:ServerSettings):Promise<void>{
    if(this.hosting||this.viewing||this.approval)throw new Error('请先停止共享和观看，再修改服务端。')
    // RelayClient also enforces this boundary; reject credential-bearing URL here before persistence.
    const u=new URL(settings.url)
    if(u.username||u.password||u.search||u.hash)throw new Error('服务地址不能包含凭证、查询参数或片段。')
    if(u.protocol!=='wss:'&&!(u.protocol==='ws:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)))throw new Error('跨设备连接必须使用 wss://；ws:// 仅允许本机测试。')
    if(u.pathname!=='/desktop-link/v1')throw new Error('服务地址路径必须是 /desktop-link/v1。')
    if(settings.token.length<32||settings.token.length>512||!/^[!-~]+$/.test(settings.token))throw new Error('连接密钥需为 32–512 个非空白 ASCII 字符。')
    await this.disconnect()
    await this.options.saveSettings({url:u.toString(),token:settings.token})
    this.configuredUrl=u.toString();this.lastError=undefined
  }
  setStreamProvider(available:boolean){
    this.streamProvider=available
    if(!available){if(this.direct?.expiresAt!==null)void this.clearDirect();void this.disableStreams()}
  }
  enableStreams(){
    if(!this.streamProvider||this.disposed||this.transition||this.localEndpoint||this.relayConnected||this.stopTask)throw new Error('请先启用 DSH Remote 并断开已有桌面连接。')
    this.listening=true
    this.lastError=undefined
  }
  async disableStreams(){
    this.listening=false
    if(this.connectionKind==='incoming-stream')await this.disconnect()
  }
  private clearDirect(forcePermanent=false):Promise<void>{
    if(this.revoking)return this.revoking
    const permanent=forcePermanent||this.direct?.expiresAt===null||this.revokeFailed
    if(!this.direct&&!permanent)return Promise.resolve()
    this.direct=undefined
    const task=Promise.resolve().then(async()=>{
      await this.backend.forget?.(permanent?this.owner():undefined)
      if(this.revokeFailed)this.lastError=undefined
      this.revokeFailed=false
    }).catch(()=>{
      this.revokeFailed=permanent
      this.lastError='本次直连已停止，但永久授权可能仍在。请重试撤销，或在 Remote 中关闭桌面数据流。'
    }).finally(()=>{this.revoking=undefined})
    this.revoking=task
    return task
  }
  async revokeDirect(){
    if(!this.direct&&!this.revokeFailed&&!this.revoking)return
    const pending=this.clearDirect()
    if(this.connectionKind==='incoming-stream'||this.transition)await this.disconnect()
    await pending
    if(this.revokeFailed)throw new Error(this.lastError)
  }
  private validGrant(grant:DirectGrant){
    return this.direct===grant&&(grant.expiresAt===null||this.now()<grant.expiresAt)&&this.streamProvider&&
      this.trusted.some(t=>t.id===grant.peerId&&t.publicKey===grant.peerKey)
  }
  async acceptStream(stream:PluginStream,remoteId?:string){
    const automatic=!this.listening,grant=this.direct
    if((automatic&&(!grant||!this.validGrant(grant)||remoteId!==grant.remoteId))||this.localEndpoint||!this.streamProvider||this.disposed||this.transition||this.relayConnected||this.stopTask||stream.signal.aborted){stream.close();return}
    this.listening=false
    this.transition=true
    const epoch=++this.endpointEpoch
    let link:StreamTransport
    try{
      await this.disconnect(false)
      if(epoch!==this.endpointEpoch||!this.streamProvider||this.disposed)throw new Error('cancelled')
      if(automatic&&(!grant||!this.validGrant(grant)))throw new Error('revoked')
      this.incomingId=remoteId
      this.connectionKind='incoming-stream'
      link=await this.attachStream(stream,false)
      if(automatic&&(!grant||!this.validGrant(grant)||!this.devices.some(d=>d.id===grant.peerId&&d.publicKey===grant.peerKey)))throw new Error('unrecognized peer')
    }catch{
      stream.close()
      await this.disconnect()
      this.lastError='Remote 桌面数据流已断开，请重新等待连接。'
      return
    }finally{this.transition=false}
    await link.finished
  }
  private currentRemote(){
    const binding=this.remoteBinding
    if(this.disposed)return false
    if(!binding)return true
    if(this.options.readRemote?.()!==binding.remote)return false
    // An explicitly selected background stream has its own device-bound
    // lifetime. Never redirect it to the foreground workspace.
    return !!binding.selected||sameRemote(binding.snapshot,readRemoteSnapshot(binding.remote))
  }
  private async attachStream(stream:PluginStream,initiator:boolean){
    const link:StreamTransport=new StreamTransport(stream,initiator,this.callbacks(()=>link),
      ()=>this.relay===link&&this.currentRemote()&&(initiator||this.streamProvider))
    this.relay=link
    await link.connect()
    if(this.relay!==link||!this.currentRemote()||stream.signal.aborted)throw new Error('连接目标已变化。')
    this.relayConnected=true
    this.lastError=undefined
    return link
  }
  async enableLocalEndpoint(port=58901):Promise<void>{
    if(this.listening)throw new Error('请先停止等待 Remote 数据流。')
    if(this.transition||this.hosting||this.viewing||this.approval)throw new Error('请先停止当前桌面会话。')
    if(this.localEndpoint)return
    if(!this.identity)throw new Error('设备身份未初始化。')
    this.transition=true;const epoch=++this.endpointEpoch
    let server:{url:string;close:()=>Promise<void>}|undefined
    try{
      await this.disconnect(false)
      const {id,name,publicKey}=this.identity,token=randomBytes(36).toString('base64url')
      server=await createRelayServer({token,host:'127.0.0.1',port,bootstrap:{id,name,publicKey}})
      if(epoch!==this.endpointEpoch||this.disposed)throw new Error('Endpoint cancelled')
      this.localEndpoint={port:Number(new URL(server.url).port),server,settings:{url:server.url,token}}
      this.connectionKind='local-endpoint'
      await this.connectTransport(this.localEndpoint.settings)
      if(epoch!==this.endpointEpoch||this.disposed)throw new Error('Endpoint cancelled')
    }catch(error){await server?.close();this.localEndpoint=undefined;throw new Error('桌面端点无法开启：端口可能被占用，或当前操作已取消。')}finally{this.transition=false}
  }
  async disableLocalEndpoint():Promise<void>{this.endpointEpoch++;await this.disconnect();const endpoint=this.localEndpoint;this.localEndpoint=undefined;await endpoint?.server.close();this.connectionKind='standalone'}
  async remoteDevices(signal:AbortSignal){
    const remote=this.options.readRemote?.()
    if(!remote||this.disposed)throw new Error('请先启用 DSH Remote。')
    const devices=await discoverDevices(remote,AbortSignal.any([signal,AbortSignal.timeout(15000)]))
    if(this.disposed||this.options.readRemote?.()!==remote)throw new Error('Remote 已重新加载，请刷新列表。')
    return devices
  }
  async connectViaRemote(port=58901,preview=false,deviceId?:string):Promise<void>{
    if(this.localEndpoint||this.listening)throw new Error('请先关闭本机端点或停止等待连接。')
    if(this.relayConnected||this.outbound||this.stopTask||this.disposed)throw new Error('请先断开现有桌面连接。')
    if(this.transition||this.hosting||this.viewing||this.approval)throw new Error('请先停止当前桌面会话。')
    const remote=this.options.readRemote?.();if(!remote)throw new Error('现有 Remote 未启用，请先启用并连接目标电脑。')
    this.transition=true;const epoch=++this.endpointEpoch
    try{
      await this.disconnect(false)
      if(this.disposed||epoch!==this.endpointEpoch||this.options.readRemote?.()!==remote)throw new Error('连接已取消。')
      const snapshot=readRemoteSnapshot(remote)
      const background=!!deviceId&&(!snapshot.connected||deviceId!==snapshot.targetId)
      const targetId=deviceId??snapshot.targetId
      if(!targetId||(!background&&!snapshot.connected))throw new Error('请从 Remote 设备列表选择在线电脑。')
      if(background&&(preview||!remote.openDesktopStream))throw new Error('按设备连接需要 Remote 插件数据流。')
      if(!preview&&remote.openDesktopStream){
        if(!background&&!snapshot.stream)throw new Error('目标 Remote 不支持插件数据流，请升级或手动选择兼容模式。')
        const opening=this.opening=new AbortController()
        const timeout=setTimeout(()=>opening.abort(),30000)
        let stream:PluginStream|undefined
        let dialing=false
        try{
          if(background){
            const devices=await this.remoteDevices(opening.signal)
            const device=devices.find(d=>d.deviceId===targetId)
            if(!device)throw new Error('Remote 设备已移除或未授权，请刷新列表。')
            if(!device.online)throw new Error('目标电脑已离线，请刷新列表后重试。')
          }
          opening.signal.throwIfAborted()
          dialing=true
          stream=await remote.openDesktopStream(targetId,opening.signal)
          clearTimeout(timeout) // Remote keeps the signal for the entire stream lifetime.
          if(opening.signal.aborted||epoch!==this.endpointEpoch||this.disposed||this.options.readRemote?.()!==remote||(!background&&!sameRemote(snapshot,readRemoteSnapshot(remote))))throw new Error('stale')
          this.connectionKind='remote-stream'
          this.remoteBinding={remote,snapshot,selected:background?targetId:undefined}
          await this.attachStream(stream,true)
          if(epoch!==this.endpointEpoch)throw new Error('cancelled')
          return
        }catch(error){
          stream?.close()
          if(epoch!==this.endpointEpoch||this.disposed)throw new Error('桌面连接已取消。')
          if(opening.signal.aborted)throw new Error('Remote 连接超时，请检查对端是否在线。')
          if(!dialing)throw error
          if(this.options.readRemote?.()!==remote||(!background&&!sameRemote(snapshot,readRemoteSnapshot(remote))))throw new Error('Remote 连接或目标已变化，请重新发起。')
          throw new Error('桌面数据流未建立。请确认对端已安装新版 Desktop Link，在 Remote → 第三方插件授权中允许桌面数据流，并已点击「等待 Remote 连接」或允许此设备直连。')
        }finally{clearTimeout(timeout);this.opening=undefined}
      }
      const info=await openRemoteEndpoint(remote,port,AbortSignal.timeout(15000))
      if(epoch!==this.endpointEpoch||this.disposed)throw new Error('Remote connection cancelled')
      this.connectionKind='remote-preview';this.remoteBinding={remote,snapshot:info.snapshot}
      await this.connectTransport({url:info.url,token:info.token},info.authority)
      this.devices=this.devices.some(d=>d.id===info.device.id)?this.devices:[info.device,...this.devices]
      if(epoch!==this.endpointEpoch||this.disposed||!sameRemote(info.snapshot,readRemoteSnapshot(remote)))throw new Error('Remote connection changed or cancelled')
    }catch(error){await this.disconnect();throw error}finally{this.transition=false}
  }
  async connect():Promise<void>{
    if(this.transition||this.hosting||this.viewing||this.approval)throw new Error('请先停止当前桌面会话。')
    if(this.listening)throw new Error('请先停止等待连接。')
    if(!this.localEndpoint)await this.disconnect()
    if(this.localEndpoint){this.connectionKind='local-endpoint';await this.connectTransport(this.localEndpoint.settings);return}
    const settings=await this.options.readSettings();if(!settings)throw new Error('请使用「复用 Remote 连接」，无需配置独立服务。')
    this.connectionKind='standalone';await this.connectTransport(settings)
  }
  private async connectTransport(settings:ServerSettings,localHostHeader?:string):Promise<void>{
    if(!this.identity)throw new Error('设备身份尚未初始化。')
    if(this.relayConnected)return
    if(this.relay)await this.disconnect()
    const relay:RelayClient=(this.options.relayFactory??(o=>new RelayClient(o)))({url:settings.url,token:settings.token,...this.callbacks(()=>relay),...(localHostHeader?{localHostHeader}:{})})
    this.relay=relay
    try{await relay.connect();if(this.relay===relay){this.relayConnected=true;this.lastError=undefined}}
    catch{if(this.relay===relay){this.lastError='无法连接独立 Desktop Link 服务，请检查地址、密钥和 TLS。';await this.disconnect()}throw new Error(this.lastError??'连接失败。')}
  }
  private callbacks(link:()=>RelayClient|StreamTransport):Omit<RelayClientOptions,'url'|'token'|'localHostHeader'>{
    if(!this.identity)throw new Error('设备身份尚未初始化。')
    return {identity:this.identity,trustedPeers:()=>this.trusted,
      onDevices:devices=>{if(this.relay===link()){this.devices=devices;this.emit('changed')}},
      onPeer:()=>this.emit('changed'),
      onMessage:(peerId,message)=>{
        const relay=link()
        if(this.relay===relay)void this.receive(peerId,message).catch(()=>{void this.stop('invalid-message');void relay.disconnectPeer(peerId).catch(()=>{})})
      },
      onDisconnect:peerId=>{
        if(this.relay!==link())return
        if(!peerId){
          this.relayConnected=false
          if(this.relay instanceof StreamTransport){
            this.remoteBinding=undefined
            this.incomingId=undefined
            this.lastError=this.direct?undefined:'桌面数据流已断开，请重新建立连接。'
          }
        }
        this.pending.forEach((p,k)=>{if(!peerId||p.peerId===peerId)this.pending.delete(k)})
        if(!peerId||this.outbound?.peerId===peerId)this.outbound=undefined
        if(!peerId||this.hosting?.peerId===peerId||this.viewing?.peerId===peerId||(this.approval&&!this.pending.has(this.approvingRequestId!)))void this.stop('connection-lost')
        this.emit('changed')
      },
      onError:()=>{if(this.relay===link()){this.lastError='加密连接失败或身份不匹配，请检查设备指纹和服务状态。';void this.stop('transport-error')}}
    }
  }
  async trust(peerId:string,publicKey:string):Promise<void>{
    const peer=this.devices.find(d=>d.id===peerId&&d.publicKey===publicKey)
    if(!peer)throw new Error('设备列表已变化，请重新核对双方指纹。')
    if(peer.id===this.identity?.id)throw new Error('不能连接自己。')
    await trustPeer(this.options.directory,peer);this.trusted=await loadTrustedPeers(this.options.directory)
    if(this.relay instanceof StreamTransport)this.relay.trustChanged()
  }
  async untrust(peerId:string):Promise<void>{
    if(this.direct?.peerId===peerId||this.revokeFailed)await this.revokeDirect()
    if(this.approvingRequestId&&this.pending.get(this.approvingRequestId)?.peerId===peerId)await this.stop('trust-revoked')
    if(this.hosting?.peerId===peerId||this.viewing?.peerId===peerId)await this.stop('trust-revoked')
    await this.relay?.disconnectPeer(peerId).catch(()=>undefined)
    await removeTrustedPeer(this.options.directory,peerId);this.trusted=await loadTrustedPeers(this.options.directory)
  }
  async requestConnected(mode:'view'|'control',signal:AbortSignal,viewerLocale?:ViewerLocale){
    const link=this.relay,peer=this.devices[0],epoch=this.endpointEpoch
    if(!(link instanceof StreamTransport)||this.connectionKind!=='remote-stream'||!peer||
      !this.trusted.some(t=>t.id===peer.id&&t.publicKey===peer.publicKey))throw new Error('首次连接请先核对双方桌面指纹。')
    for(let n=0;n<200&&!link.ready&&this.relayConnected&&epoch===this.endpointEpoch&&!signal.aborted;n++)
      await new Promise(resolve=>setTimeout(resolve,50))
    signal.throwIfAborted()
    if(!link.ready||this.relay!==link||epoch!==this.endpointEpoch)throw new Error('桌面通道未就绪，请检查双方指纹信任。')
    await this.request(peer.id,mode,viewerLocale)
  }
  async request(peerId:string,mode:'view'|'control',viewerLocale?:ViewerLocale):Promise<void>{
    if(!this.relayConnected||!this.relay)throw new Error('请先连接服务。')
    if(this.hosting||this.viewing||this.outbound||this.approval)throw new Error('初版同一设备只允许一个桌面会话，请先停止当前会话。')
    if(!this.trusted.some(t=>t.id===peerId))throw new Error('请先在双方设备本地核对并信任指纹。')
    this.viewerNotice=undefined
    const requestId=randomUUID(),outbound={peerId,requestId,mode,at:this.now(),viewerLocale},relay=this.relay
    this.outbound=outbound
    try{await relay.requestPeer(peerId);if(this.outbound!==outbound||this.relay!==relay||!this.relayConnected||this.disposed)throw new Error('Request cancelled');await relay.send(peerId,{type:'request',requestId,mode})}catch{if(this.outbound===outbound)this.outbound=undefined;throw new Error('无法建立加密桌面连接或请求已取消。确认双方已互相信任，且目标在线。')}
  }
  async sources():Promise<CaptureSource[]>{
    if(this.incomingId)await this.detectDirect()
    return this.backend.sources()
  }
  async nativeStatus(){return {capability:this.nativeCapability,status:await this.backend.status()}}
  async approve(requestId:string,sourceId:string,mode:'view'|'control',remember:boolean|'permanent'=false):Promise<void>{
    return this.startSharing(requestId,sourceId,mode,remember)
  }
  private async startSharing(requestId:string,sourceId:string,mode:'view'|'control',remember:boolean|'permanent',resume?:DirectGrant):Promise<void>{
    if(this.hosting||this.viewing||this.outbound||this.approval||this.stopTask)throw new Error('当前桌面正被使用或收尾，请稍后重试。')
    const p=this.pending.get(requestId)
    if(!p||this.now()-p.at>60000)throw new Error('共享请求已过期。')
    if(mode==='control'&&p.mode!=='control')throw new Error('不能将只看请求提升为控制。')
    if(!this.trusted.some(t=>t.id===p.peerId&&t.publicKey===p.peerKey)||!this.relayConnected)throw new Error('设备信任或连接已失效。')
    if(remember&&(this.direct||this.revoking||this.revokeFailed))throw new Error('请先撤销现有直连授权，再授予新的权限。')
    if(remember==='permanent'&&!this.permanentSupported)throw new Error('请更新本机原生组件后再选择永久授权。')
    const remoteId=this.incomingId
    if((remember||resume)&&(!remoteId||this.connectionKind!=='incoming-stream'||!(this.relay instanceof StreamTransport)||!this.relay.ready||!this.directSupported))throw new Error('直连需要新版原生组件和已验证的 Remote 入站通道，请先读取显示器。')
    const checkDirect=()=>{
      if(resume&&(!this.validGrant(resume)||resume.remoteId!==this.incomingId||resume.peerId!==p.peerId||resume.peerKey!==p.peerKey||
        resume.source.id!==sourceId||mode==='control'&&resume.mode!=='control'))throw new Error('直连授权无效。')
    }
    checkDirect()
    let nativeRequested=false
    this.approval=true;this.approvingRequestId=requestId;const epoch=++this.frameEpoch
    try {
      const source=(await this.backend.sources()).find(s=>s.id===sourceId)
      if(!source)throw new Error('请选择当前可用的显示器。')
      if(!this.approval||this.frameEpoch!==epoch||!this.relayConnected||this.pending.get(requestId)!==p||!this.trusted.some(t=>t.id===p.peerId&&t.publicKey===p.peerKey))throw new Error('共享请求已取消或设备连接已失效。')
      checkDirect()
      if(resume&&(source.width!==resume.source.width||source.height!==resume.source.height||source.name!==resume.source.name))throw new Error('显示器已变化，请重新授权。')
      const direct=resume??(remember?{id:randomUUID(),remoteId:remoteId!,peerId:p.peerId,peerKey:p.peerKey,mode,source,expiresAt:remember==='permanent'?null:this.now()+8*3600000}:undefined)
      const s:Session={direct,peerId:p.peerId,peerKey:p.peerKey,id:randomUUID(),mode,source,heartbeatAt:this.now(),localAt:this.now()}
      nativeRequested=true
      await this.backend.start(sourceId,mode==='control',{name:this.trusted.find(t=>t.id===p.peerId)!.name,fingerprint:identityFingerprint(p.peerKey)},
        direct?{directId:direct.id,remoteId:direct.remoteId,resume:!!resume,
          ...(direct.expiresAt===null?{permanent:true as const,owner:this.owner(),peerId:p.peerId,source}:{})}:undefined)
      checkDirect()
      if(!this.approval||this.frameEpoch!==epoch||!this.relayConnected||this.pending.get(requestId)!==p||this.now()-p.at>120000||!this.trusted.some(t=>t.id===p.peerId&&t.publicKey===p.peerKey))throw new Error('共享授权期间请求、信任或连接已失效。')
      if(remember)this.direct=direct
      s.heartbeatAt=this.now();s.localAt=this.now()
      this.hosting=s;this.pending.delete(requestId)
      await this.relay!.send(p.peerId,{type:'grant',requestId,sessionId:s.id,mode,source})
      if(this.hosting!==s||this.frameEpoch!==epoch)throw new Error('共享会话在授权完成前已停止。')
      this.mediaAllowed=true;void this.flushFrame()
      this.lastError=undefined
    }catch(error){
      if(remember&&nativeRequested)await this.clearDirect(remember==='permanent')
      else if(resume&&this.direct===resume&&resume.expiresAt!==null)await this.clearDirect()
      if(nativeRequested)await this.stop('approval-failed')
      throw error
    }finally{if(this.approvingRequestId===requestId){this.approval=false;this.approvingRequestId=undefined}}
  }
  async deny(requestId:string):Promise<void>{const p=this.pending.get(requestId);if(!p)return;this.pending.delete(requestId);if(this.approvingRequestId===requestId)await this.stop('approval-denied');await this.relay?.send(p.peerId,{type:'deny',requestId,reason:'local-user-denied'}).catch(()=>undefined)}
  async heartbeat(sessionId:string):Promise<void>{
    if(this.hosting?.id===sessionId){if(this.now()-this.hosting.localAt>=5000||this.now()-this.hosting.heartbeatAt>=5000){await this.stop('expired-local-heartbeat');throw new Error('Sharing lease expired')}this.hosting.localAt=this.now()}
    if(this.viewing?.id===sessionId){if(this.now()-this.viewing.localAt>=5000){await this.stop('expired-viewer-heartbeat');throw new Error('Viewer lease expired')}this.viewing.localAt=this.now();await this.relay?.send(this.viewing.peerId,{type:'heartbeat',sessionId})}
  }
  async input(sessionId:string,event:InputEvent,origin:'inline'|'native'='inline'):Promise<void>{
    const s=this.viewing;if(!s||s.id!==sessionId||s.mode!=='control'||this.now()-s.localAt>=5000)throw new Error('未获得当前有效桌面控制权。')
    if(!this.acceptViewerInput(origin))return
    const parsed=validateInputEvent(event)
    if(parsed.type==='heartbeat')throw new Error('请使用专用心跳通道。')
    const epoch=this.viewerEpoch
    if(this.viewerQueued>=32){await this.stop('viewer-input-overflow');throw new Error('Desktop input queue overflow')}
    this.viewerQueued++
    const task=this.viewerWork.then(async()=>{
      if(this.viewing!==s||this.viewerEpoch!==epoch||!this.acceptViewerInput(origin))return
      if(!this.currentRemote()||this.now()-s.localAt>=5000||(this.relay instanceof StreamTransport&&(!this.frame||this.now()-this.frame.at>=2000))){
        void this.stop('stale-desktop');throw new Error('Remote 连接或桌面画面已失效，已停止控制。')
      }
      const id=parsed.type==='key'?`key:${parsed.code}`:parsed.type==='button'?`button:${parsed.button}`:undefined
      if(id&&'down' in parsed&&!parsed.down&&!this.viewerPressed.has(id))return
      if(id&&'down' in parsed&&parsed.down)this.viewerPressed.set(id,{...parsed,down:false} as Releases)
      // A drag release uses the last forwarded pointer location.
      if('x' in parsed)for(const [key,up]of this.viewerPressed)if(up.type==='button')this.viewerPressed.set(key,{...up,x:parsed.x,y:parsed.y})
      await this.relay!.send(s.peerId,{type:'input',sessionId,event:parsed})
      if(id&&'down' in parsed&&!parsed.down)this.viewerPressed.delete(id)
    }).finally(()=>{this.viewerQueued--})
    this.viewerWork=task.catch(()=>undefined)
    await task
  }
  private acceptViewerInput(origin:'inline'|'native'):boolean{
    return origin==='native'?!!this.presentation?.focused&&!this.presentation.abort.signal.aborted:!this.presentation
  }
  async releaseViewerKeys(sessionId:string,origin:'inline'|'native'='inline'):Promise<void>{
    const s=this.viewing
    if(s?.id!==sessionId||s.mode!=='control'||(origin==='native')!==!!this.presentation)return
    this.viewerEpoch++
    const task=this.viewerWork.then(async()=>{
      if(this.viewing!==s||!this.currentRemote()||this.now()-s.localAt>=5000)return
      for(const [key,event]of this.viewerPressed){
        if(this.viewing!==s)return
        await this.relay!.send(s.peerId,{type:'input',sessionId,event})
        this.viewerPressed.delete(key)
      }
    })
    this.viewerWork=task.catch(()=>undefined)
    try{await task}catch{if(this.viewing===s)void this.stop('viewer-input-release-failed')}
  }
  private startViewerWindow(session:Session,locale:ViewerLocale){
    const p:NativePresentation={session,abort:new AbortController(),focused:false,beating:false,beatAt:this.now()}
    this.presentation=p
    const fallback=()=>{
      if(this.presentation!==p)return
      this.presentation=undefined;clearTimeout(p.openingTimeout);p.abort.abort();this.viewerNotice='inline-fallback';this.emit('changed')
    }
    p.openingTimeout=setTimeout(fallback,6500);p.openingTimeout.unref()
    void this.beatViewer(p)
    void (this.options.openViewer??openNativeViewer)(session.mode,locale,{
      focus:focused=>{
        if(this.presentation!==p)return
        p.focused=focused
        if(!focused)void this.releaseViewerKeys(session.id,'native')
      },
      input:event=>{
        if(this.presentation!==p||!p.focused||session.mode!=='control')return
        void this.input(session.id,event,'native').catch(()=>{if(this.presentation===p)void this.stop('viewer-input-failed')})
      },
      closed:failed=>{
        if(this.presentation!==p)return
        if(failed)this.lastError='Desktop Link: 观看窗口异常退出，已停止观看。'
        void this.stop('viewer-window-closed')
      }
    },p.abort.signal).then(window=>{
      if(this.presentation!==p){window.close();return}
      clearTimeout(p.openingTimeout)
      p.window=window
      if(this.frame)window.frame(this.frame)
      void this.beatViewer(p)
      this.emit('changed')
    }).catch(fallback)
  }
  private async beatViewer(p:NativePresentation){
    if(this.presentation!==p||p.beating)return
    p.beating=true;p.beatAt=this.now()
    try{await this.heartbeat(p.session.id)}
    catch{if(this.presentation===p)void this.stop('viewer-heartbeat-failed')}
    finally{p.beating=false}
  }
  private async receive(peerId:string,value:ControlMessage):Promise<void>{
    if(this.disposed)return
    const m=validateControlMessage(value),peer=this.trusted.find(p=>p.id===peerId)
    if(!peer)throw new Error('Untrusted peer')
    switch(m.type){
      case 'request':{
        if(this.pending.size>=16||this.hosting||this.viewing||this.outbound||this.approval){await this.relay?.send(peerId,{type:'deny',requestId:m.requestId,reason:'host-busy'});return}
        if([...this.pending.values()].some(p=>p.peerId===peerId))return
        this.pending.set(m.requestId,{peerId,peerKey:peer.publicKey,requestId:m.requestId,mode:m.mode,at:this.now()})
        const grant=this.direct
        if(grant&&this.validGrant(grant)&&this.incomingId===grant.remoteId&&peerId===grant.peerId&&peer.publicKey===grant.peerKey&&this.connectionKind==='incoming-stream'){
          if(m.mode==='control'&&grant.mode==='view'){await this.deny(m.requestId);break}
          try{await this.startSharing(m.requestId,grant.source.id,m.mode,false,grant)}
          catch{
            if(this.direct===grant&&grant.expiresAt!==null)await this.clearDirect()
            this.lastError='本次直连失败。请检查原生权限和显示器，必要时撤销并重新授权。'
            await this.deny(m.requestId)
          }
        }
        break
      }
      case 'grant':{
        const o=this.outbound
        if(!o||o.peerId!==peerId||o.requestId!==m.requestId||this.now()-o.at>120000||this.hosting||this.viewing||m.mode==='control'&&o.mode!=='control')throw new Error('Unsolicited grant')
        this.viewing={peerId,peerKey:peer.publicKey,id:m.sessionId,mode:m.mode,source:m.source,heartbeatAt:this.now(),localAt:this.now()};this.outbound=undefined;this.frame=undefined
        if(o.viewerLocale)this.startViewerWindow(this.viewing,o.viewerLocale)
        break
      }
      case 'deny':if(this.outbound?.peerId===peerId&&this.outbound.requestId===m.requestId){this.outbound=undefined;this.lastError='对方拒绝了请求或当前桌面正在使用。'}break
      case 'stop':if(this.hosting?.peerId===peerId&&this.hosting.id===m.sessionId||this.viewing?.peerId===peerId&&this.viewing.id===m.sessionId)await this.stop(m.reason,false);break
      case 'heartbeat':{
        const s=this.hosting;if(!s||s.peerId!==peerId||s.id!==m.sessionId||s.peerKey!==peer.publicKey||this.now()-s.heartbeatAt>=5000||this.now()-s.localAt>=5000)throw new Error('Stale or expired heartbeat')
        s.heartbeatAt=this.now();await this.enqueueInput(s,{type:'heartbeat'});break
      }
      case 'input':{
        const s=this.hosting
        if(!s||s.peerId!==peerId||s.id!==m.sessionId||s.peerKey!==peer.publicKey||s.mode!=='control'||this.now()-s.heartbeatAt>5000||this.now()-s.localAt>5000)throw new Error('Control lease rejected')
        if(this.now()-this.inputWindow>1000){this.inputWindow=this.now();this.inputCount=0}
        if(++this.inputCount>180)throw new Error('Input rate exceeded')
        if(m.event.type==='heartbeat')throw new Error('Heartbeat must use dedicated message')
        await this.enqueueInput(s,m.event);break
      }
      case 'frame':{
        const s=this.viewing;if(!s||s.peerId!==peerId||s.id!==m.sessionId)throw new Error('Unsolicited frame')
        if(this.frame&&m.sequence<=this.frame.sequence)throw new Error('Stale frame')
        this.frame={bytes:Buffer.from(m.base64,'base64'),sequence:m.sequence,sessionId:m.sessionId,width:m.width,height:m.height,at:this.now()}
        this.presentation?.window?.frame(this.frame);break
      }
    }
    this.emit('changed')
  }
  private enqueueInput(session:Session,event:InputEvent):Promise<void>{
    if(this.queuedInputs>=32)throw new Error('Native input queue overflow')
    this.queuedInputs++;const epoch=this.frameEpoch
    const task=this.inputChain.then(async()=>{
      if((session.direct&&!this.validGrant(session.direct))||!this.currentRemote()||this.hosting!==session||this.frameEpoch!==epoch||this.now()-session.heartbeatAt>=5000||this.now()-session.localAt>=5000)throw new Error('Input session/lease changed while queued')
      await this.backend.input(event)
    }).finally(()=>{this.queuedInputs--})
    this.inputChain=task.catch(()=>undefined);return task
  }
  frameFor(sessionId:string):LatestFrame|undefined{return this.viewing?.id===sessionId&&this.frame?.sessionId===sessionId?this.frame:undefined}
  private async flushFrame():Promise<void>{
    if(this.frameSending||!this.mediaAllowed)return
    this.frameSending=true
    const runEpoch=this.frameEpoch,runSession=this.hosting,relay=this.relay
    try{while(this.sendFrame){const frame=this.sendFrame;this.sendFrame=undefined;if(!runSession||(runSession.direct&&!this.validGrant(runSession.direct))||!relay||runEpoch!==this.frameEpoch||this.hosting!==runSession)break
      await relay.send(runSession.peerId,{type:'frame',sessionId:runSession.id,...frame})
      if(runEpoch!==this.frameEpoch)break
    }}catch{if(runEpoch===this.frameEpoch&&this.hosting===runSession){this.lastError='屏幕传输中断，已停止共享。';void this.stop('media-failed')}}finally{this.frameSending=false;if(this.sendFrame&&this.mediaAllowed)void this.flushFrame()}
  }
  private async tick():Promise<void>{
    const now=this.now()
    if(this.direct&&this.streamProvider&&!this.validGrant(this.direct)){await this.revokeDirect().catch(()=>{});return}
    // A direct session is supervised by the host runtime and native indicator.
    // The viewer must still renew its own independent lease over the encrypted stream.
    if(this.hosting?.direct&&this.validGrant(this.hosting.direct)&&now-this.hosting.localAt<5000)this.hosting.localAt=now
    if(this.remoteBinding&&!this.currentRemote()){await this.disconnect();this.lastError='Remote 连接或目标已变化，桌面会话已停止。';return}
    for(const [id,p]of this.pending)if(now-p.at>(this.approvingRequestId===id?120000:60000))this.pending.delete(id)
    if(this.outbound&&now-this.outbound.at>120000){const p=this.outbound;this.outbound=undefined;this.lastError='桌面请求超时，请重新发起。';await this.relay?.disconnectPeer(p.peerId).catch(()=>undefined)}
    if(this.hosting&&(now-this.hosting.heartbeatAt>=5000||now-this.hosting.localAt>=5000))await this.stop('sharing-heartbeat-expired')
    if(this.viewing&&this.relay instanceof StreamTransport&&now-(this.frame?.at??this.viewing.heartbeatAt)>5000)await this.stop('frame-timeout')
    if(this.viewing&&now-this.viewing.localAt>5000)await this.stop('viewer-heartbeat-expired')
    const p=this.presentation;if(p&&now-p.beatAt>=1000)await this.beatViewer(p)
  }
  async stop(reason='local-user-stopped',notify=true):Promise<void>{
    const revoke=reason==='local-user-stopped'&&notify&&(!this.viewing&&!this.outbound||this.hosting?.direct)?this.clearDirect():undefined
    if(reason==='local-user-stopped'){this.endpointEpoch++;this.opening?.abort();if(this.transition&&this.relay instanceof StreamTransport)await this.relay.close()}
    if(this.stopTask)return this.stopTask
    const cancelled=this.approvingRequestId&&this.pending.get(this.approvingRequestId)
    if(cancelled)this.pending.delete(cancelled.requestId)
    this.approval=false;this.approvingRequestId=undefined;this.frameEpoch++;this.mediaAllowed=false;this.sendFrame=undefined
    const sessions=[this.hosting,this.viewing].filter((s):s is Session=>!!s),outbound=this.outbound
    const presenting=this.presentation;this.presentation=undefined;clearTimeout(presenting?.openingTimeout);presenting?.abort.abort();presenting?.window?.close()
    this.viewerEpoch++;this.viewerPressed.clear()
    this.hosting=undefined;this.viewing=undefined;this.frame=undefined;this.outbound=undefined
    const task=(async()=>{
      await this.backend.stop().catch(()=>undefined)
      await revoke
      if(notify&&cancelled)await this.relay?.send(cancelled.peerId,{type:'deny',requestId:cancelled.requestId,reason:'approval-cancelled'}).catch(()=>undefined)
      if(notify)await Promise.all(sessions.map(s=>this.relay?.send(s.peerId,{type:'stop',sessionId:s.id,reason:reason.slice(0,128)}).catch(()=>undefined)))
      if(outbound)await this.relay?.disconnectPeer(outbound.peerId).catch(()=>undefined)
      this.emit('changed')
    })()
    this.stopTask=task
    try{await task}finally{if(this.stopTask===task)this.stopTask=undefined}
  }
  async disconnect(cancelTransition=true):Promise<void>{if(cancelTransition){this.endpointEpoch++;this.opening?.abort();this.listening=false}await this.stop('disconnected');const relay=this.relay;this.relay=undefined;this.relayConnected=false;this.devices=[];this.pending.clear();this.incomingId=undefined;this.remoteBinding=undefined;await relay?.close();if(cancelTransition)this.connectionKind='standalone'}
  async close():Promise<void>{if(this.disposed)return;this.disposed=true;this.direct=undefined;if(this.timer)clearInterval(this.timer);this.endpointEpoch++;await this.disableLocalEndpoint();await this.revoking;await this.backend.close();this.removeAllListeners()}
}
