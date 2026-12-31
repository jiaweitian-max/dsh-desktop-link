import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { SecurePeer } from '../core/secure-peer.js'
import { MAX_PACKET_BYTES, deviceDescriptorSchema, channelSchema, securePacketSchema, parseBoundedJSON, type DeviceDescriptor, type ControlMessage, type Channel } from '../core/protocol.js'
import type { RelayClientOptions } from '../core/relay-client.js'

export const STREAM_ENDPOINT = 'dsh-desktop-link/desktopV1'
export interface PluginStream {
  signal: AbortSignal
  read(): Promise<Uint8Array | null>
  write(bytes: Uint8Array): Promise<void>
  close(): void
}
const wireSchema = z.discriminatedUnion('type', [
  z.object({ type:z.literal('hello'), version:z.literal(1), device:deviceDescriptorSchema, nonce:z.string().uuid() }).strict(),
  z.object({ type:z.literal('pinned') }).strict(),
  z.object({ type:z.literal('packet'), channel:channelSchema, packet:securePacketSchema }).strict()
])
type Callbacks = Omit<RelayClientOptions,'url'|'token'|'localHostHeader'>
// One authorized Remote stream, two independently pinned Noise channels.
// Remote fragments writes at 24 KiB and rejects concurrent writers.
export class StreamTransport {
  private nonce:string = randomUUID()
  private peer?: DeviceDescriptor
  private writer = Promise.resolve()
  private links = new Map<Channel,SecurePeer>()
  private notified = false
  private remotePinned = false
  private closed = false
  private hello = Promise.withResolvers<void>()
  private done = Promise.withResolvers<void>()
  readonly finished = this.done.promise
  constructor(private stream:PluginStream, private initiator:boolean, private callbacks:Callbacks, private current:()=>boolean) {
    void this.hello.promise.catch(()=>{})
    stream.signal.addEventListener('abort', this.end, {once:true})
  }
  async connect() {
    const timer = setTimeout(this.end,10000)
    try {
      const {id,name,publicKey} = this.callbacks.identity
      void this.pump().catch(this.end)
      await Promise.all([this.write({type:'hello',version:1,device:{id,name,publicKey},nonce:this.nonce}),this.hello.promise])
      this.check()
    } finally {clearTimeout(timer)}
  }
  private check() {
    if(this.closed || this.stream.signal.aborted || !this.current()) throw new Error('Desktop stream closed or target changed')
  }
  private pinned() {
    return !!this.peer && this.callbacks.trustedPeers().some(p=>p.id===this.peer!.id && p.publicKey===this.peer!.publicKey)
  }
  private write(message:unknown) {
    const payload=Buffer.from(JSON.stringify(message))
    if(!payload.length || payload.length>MAX_PACKET_BYTES) throw new Error('Desktop packet exceeds limit')
    const header=Buffer.alloc(4)
    header.writeUInt32BE(payload.length)
    const task=this.writer.then(async()=>{this.check();await this.stream.write(Buffer.concat([header,payload]))})
    this.writer=task.catch(this.end)
    return task
  }
  private async pump() {
    // Fixed capacity even for one-byte reads or an untrusted length prefix.
    const buf=Buffer.alloc(MAX_PACKET_BYTES+4)
    let used=0,limit=4
    while(!this.closed) {
      const bytes=await this.stream.read()
      this.check()
      if(!bytes?.length) return this.end()
      for(let off=0;off<bytes.length;) {
        const take=Math.min(limit-used,bytes.length-off)
        buf.set(bytes.subarray(off,off+take),used)
        used+=take;off+=take
        if(used!==limit)continue
        if(limit===4) {
          const size=buf.readUInt32BE()
          if(!size || size>MAX_PACKET_BYTES) throw new Error('Invalid stream packet size')
          limit=4+size
        } else {
          await this.receive(wireSchema.parse(parseBoundedJSON(buf.subarray(4,limit))))
          used=0;limit=4
        }
      }
    }
  }
  private async receive(m:z.infer<typeof wireSchema>) {
    this.check()
    if(m.type==='hello') {
      if(this.peer || m.device.id===this.callbacks.identity.id) throw new Error('Unexpected desktop identity')
      this.peer=m.device
      if(!this.initiator) this.nonce=m.nonce
      this.callbacks.onDevices([{...m.device}])
      this.hello.resolve()
      this.trustChanged()
      return
    }
    if(!this.peer)throw new Error('Missing desktop identity')
    if(m.type==='pinned') {
      if(this.remotePinned)throw new Error('Duplicate trust notification')
      this.remotePinned=true
      this.trustChanged()
      return
    }
    const link=this.links.get(m.channel)
    if(!link || !this.pinned())throw new Error('Untrusted desktop channel')
    await link.receive(m.packet)
  }
  trustChanged() {
    if(!this.peer || !this.pinned() || this.closed)return
    if(!this.notified) {
      this.notified=true
      void this.write({type:'pinned'}).catch(this.end)
    }
    if(!this.remotePinned || this.links.size)return
    const peer=this.peer
    for(const channel of ['control','media'] as const) {
      const link=new SecurePeer({
        identity:this.callbacks.identity,peer,channel,connectionId:this.nonce,role:this.initiator?'initiator':'responder',
        send:packet=>this.write({type:'packet',channel,packet}),
        onMessage:message=>{
          this.check()
          if(!this.pinned() || !this.ready)throw new Error('Desktop channel not authorized')
          this.callbacks.onMessage(peer.id,message)
        },
        onError:this.end
      })
      this.links.set(channel,link)
      void link.start().then(()=>this.callbacks.onPeer(peer,channel,link)).catch(this.end)
    }
  }
  get ready(){return !this.closed && !!this.links.get('control')?.ready && !!this.links.get('media')?.ready}
  async requestPeer(peerId:string) {
    this.check()
    if(this.peer?.id!==peerId || !this.pinned() || !this.remotePinned || this.links.size!==2)throw new Error('Both peers must trust each other')
    await Promise.all([...this.links.values()].map(l=>l.start()))
    this.check()
  }
  async send(peerId:string,message:ControlMessage) {
    this.check()
    if(!this.ready || this.peer?.id!==peerId || !this.pinned())throw new Error('Desktop peer unavailable')
    await this.links.get(message.type==='frame'?'media':'control')!.send(message)
  }
  async disconnectPeer(peerId:string) {if(this.peer?.id===peerId)this.end()}
  async close(){this.end()}
  private end=()=>{
    if(this.closed)return
    this.closed=true
    this.stream.signal.removeEventListener('abort',this.end)
    for(const link of this.links.values())link.close()
    this.hello.reject(new Error('Remote desktop stream closed'))
    this.stream.close()
    this.callbacks.onDevices([])
    this.callbacks.onDisconnect()
    this.done.resolve()
  }
}
