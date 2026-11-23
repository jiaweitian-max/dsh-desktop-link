import { describe,it,expect,afterEach } from 'vitest'
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { generateKeyPair } from '../src/vendor/remote-crypto/index.js'
import { bootstrapPreview,openRemoteEndpoint,readRemoteSnapshot,sameRemote,validatePreviewUrl,type RemoteControl } from '../src/host/remote-adapter.js'
const closes:(()=>Promise<void>)[]=[]
afterEach(async()=>{while(closes.length)await closes.pop()!()})
async function preview(body:unknown,status=200){
  let authority='',seen:any
  const server=createServer((req,res)=>{seen={host:req.headers.host,origin:req.headers.origin,url:req.url,method:req.method};if(req.headers.host!==authority){res.writeHead(403);res.end();return}res.writeHead(status);res.end(JSON.stringify(body))})
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));const address=server.address() as any;authority=`dsh-${randomBytes(24).toString('hex')}.localhost:${address.port}`
  closes.push(()=>new Promise<void>((resolve,reject)=>{server.close(e=>e?reject(e):resolve());server.closeAllConnections()}))
  return {authority,port:address.port,url:`http://${authority}/`,seen:()=>seen}
}
describe('Existing Remote adapter public-control boundary',()=>{
  it('accepts only exact unpredictable loopback preview addresses, never arbitrary network targets',()=>{
    const host=`dsh-${'a'.repeat(48)}.localhost`
    expect(validatePreviewUrl(`http://${host}:12345/`)).toEqual({url:'ws://127.0.0.1:12345/desktop-link/v1',authority:host+':12345',port:12345})
    for(const url of ['http://example.com:12345/','http://127.0.0.1:12345/',`https://${host}:12345/`,`http://${host}:12345/evil`,`http://${host}:12345/?token=x`,`http://user:secret@${host}:12345/`,`http://${host}:80/`])expect(()=>validatePreviewUrl(url)).toThrow()
  })
  it('uses only public preview.open and ephemeral endpoint token; no account login or credential read',async()=>{
    const device={id:'host',name:'Host',publicKey:generateKeyPair().publicKey},token='x'.repeat(48),p=await preview({version:1,device,token})
    const calls:any[]=[]
    const remote:RemoteControl={status:()=>({connected:true,mode:'remote',connectedTargetDeviceId:'remote-host',transport:'P2P',recoveryGeneration:1}),handleControl:async(action,payload)=>{calls.push({action,payload});return {ok:true,value:{url:p.url}}}}
    const result=await openRemoteEndpoint(remote,58901,AbortSignal.timeout(3000))
    expect(calls).toEqual([{action:'preview.open',payload:{port:58901}}]);expect(result.device).toEqual(device);expect(result.token).toBe(token)
    expect(p.seen()).toEqual({host:p.authority,origin:undefined,url:'/desktop-link/bootstrap',method:'POST'})
  })
  it('rejects missing authorization, changed target/generation, denial and malformed bootstrap',async()=>{
    const missing:RemoteControl={status:()=>({connected:false}),handleControl:async()=>{throw new Error('Must not call')}}
    await expect(openRemoteEndpoint(missing,58901,AbortSignal.timeout(3000))).rejects.toThrow('先')
    let generation=1
    const changed:RemoteControl={status:()=>({connected:true,mode:'remote',connectedTargetDeviceId:'h',recoveryGeneration:generation}),handleControl:async()=>{generation++;return {ok:true,value:{url:'http://invalid/'}}}}
    await expect(openRemoteEndpoint(changed,58901,AbortSignal.timeout(3000))).rejects.toThrow('变化')
    const p=await preview({version:1,device:{id:'h',name:'bad',publicKey:'bad'},token:'x'.repeat(48)})
    await expect(bootstrapPreview(p.port,p.authority,AbortSignal.timeout(3000))).rejects.toThrow('invalid')
    await expect(bootstrapPreview(p.port,'example.com:'+p.port,AbortSignal.timeout(3000))).rejects.toThrow()
  })
  it('never treats reconnect generation or target switching as the same desktop authority',()=>{
    const s=readRemoteSnapshot({status:()=>({connected:true,mode:'remote',connectedTargetDeviceId:'h',recoveryGeneration:1}),handleControl:async()=>{}})
    expect(sameRemote(s,{...s,generation:2})).toBe(false)
    expect(sameRemote(s,{...s,targetId:'other'})).toBe(false)
    expect(sameRemote(s,{...s,connected:false})).toBe(false)
    expect(sameRemote(s,{...s})).toBe(true)
    expect(readRemoteSnapshot({status:()=>({connected:true,mode:'remote',connectedTargetDeviceId:'h'}),handleControl:async()=>{}}).connected).toBe(false)
  })
})
