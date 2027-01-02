import {describe,it,expect} from 'vitest'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

function panel(status:any,rows:any[]=[],screen=""){
  let afterSources=false
  const calls:string[]=[],payloads:unknown[]=[]
  let component:any,locale:any,first=true
  const react={
    createElement:(type:string,props:any,...children:any[])=>({type,props,children}),
    useRef:(current:any)=>({current}),useEffect:()=>{},useCallback:(fn:any)=>fn,
    useState:(initial:any)=>{const value=first?status:initial?.rows?{rows,loading:false}:afterSources?screen:initial;afterSources=Array.isArray(initial);first=false;return [value,()=>{}]}
  }
  const ctx={
    effect:(fn:any)=>fn(),locale:{register:(_:string,v:any)=>{locale=v.zh},bind:()=> (key:string)=>locale[key]},
    connection:{rpc:{call:async(_:string,key:string,payload:unknown)=>{calls.push(key);payloads.push(payload);return {ok:true,value:status}}}},
    slots:{inject:(_:string,fn:any)=>fn(),register:({name}:any,fn:any)=>{if(name==='main')component=fn}}
  }
  const load=({factory}:any)=>factory(()=>react).apply(ctx)
  runInNewContext(readFileSync('src/client/client.js','utf8'),{window:{__ModuleLoader__:{load}}})
  const tree=component()
  const buttons=new Map<string,any>()
  function visit(node:any){
    if(Array.isArray(node)){node.forEach(visit);return}
    if(node?.type==='button')buttons.set(node.children[0],node.props)
    node?.children?.forEach(visit)
  }
  visit(tree)
  return {buttons,calls,payloads,tree:JSON.stringify(tree)}
}
const state={version:'0.3.0-preview.6',canDiscover:true,remote:{connected:true,stream:true,targetName:'Office',targetId:'work',transport:'P2P'},endpoint:{enabled:false},stream:{available:true},devices:[]}
const hosts=[{deviceId:'work',name:'Office',platform:'darwin',online:true},{deviceId:'home',name:'Home',platform:'win32',online:false}]
describe('Desktop Link panel with simulated DSH hooks',()=>{
  it('renders before first poll, then shows the selected Remote target and uses the stream action',async()=>{
    expect(panel(null).buttons.has('复用 Remote 连接')).toBe(false)
    const ui=panel(state,hosts)
    expect(ui.tree).toContain('Office')
    expect(ui.tree).toContain('P2P')
    expect(ui.buttons.has('连接桌面')).toBe(false)
    expect(ui.buttons.get('复用 Remote 连接').disabled).toBe(false)
    await ui.buttons.get('复用 Remote 连接').onClick()
    expect(ui.calls).toEqual(['remote.connect'])
    expect(ui.payloads).toEqual([{deviceId:'work'}])
  })
  it('opens the selected online device without a workspace, and never dials offline rows',async()=>{
    const local={...state,remote:{connected:false}}
    const ui=panel(local,hosts)
    expect(ui.tree).toContain('macOS · 在线')
    expect(ui.tree).toContain('Windows · 离线')
    expect(ui.buttons.has('复用 Remote 连接')).toBe(false)
    expect(ui.buttons.get('连接桌面').disabled).toBe(false)
    await ui.buttons.get('连接桌面').onClick()
    expect(ui.payloads).toEqual([{deviceId:'work'}])
    expect(panel(local,[hosts[1]]).buttons.has('连接桌面')).toBe(false)
    expect(panel({...local,transitioning:true},hosts).buttons.get('连接桌面').disabled).toBe(true)
    expect(panel({...local,stream:{listening:true}},hosts).buttons.has('连接桌面')).toBe(false)
  })
  it('separates the chosen desktop from another foreground workspace',async()=>{
    const ui=panel(state,[...hosts,{deviceId:'third',name:'Studio',online:true,platform:'linux'}])
    await ui.buttons.get('连接桌面').onClick()
    expect(ui.payloads).toEqual([{deviceId:'third'}])
    const connected=panel({...state,connected:true,connectionKind:'remote-stream',transport:'Remote Stream',devices:[{name:'Studio',id:'desk'}]})
    expect(connected.tree).toContain('Studio')
    expect(connected.tree).not.toContain('Office')
  })
  it('allows the receiving side to wait without an outgoing Remote target',async()=>{
    const ui=panel({...state,remote:{connected:false}})
    expect(ui.buttons.get('等待 Remote 连接').disabled).toBe(false)
    await ui.buttons.get('等待 Remote 连接').onClick()
    expect(ui.calls).toEqual(['stream.enable'])
    const waiting=panel({...state,stream:{available:true,listening:true}})
    expect(waiting.buttons.has('复用 Remote 连接')).toBe(false)
    await waiting.buttons.get('取消等待').onClick()
    expect(waiting.calls).toEqual(['stream.disable'])
  })
  it('sends a single direct request and exposes revocation on the host',async()=>{
    const paired={...state,trusted:[{id:'p',name:'Paired'}]}
    const ui=panel(paired,hosts)
    await ui.buttons.get('直连控制').onClick()
    expect(ui.payloads).toEqual([{deviceId:'work',mode:'control',locale:'en'}])
    const host=panel({...paired,direct:{peerId:'p',mode:'view',source:{name:'Screen'},expiresAt:12345}})
    expect(host.tree).toContain('已允许免确认直连')
    await host.buttons.get('撤销直连并断开').onClick()
    expect(host.calls).toEqual(['direct.revoke'])
  })
  it('offers permanent access only for supported scopes and renders no expiration date',async()=>{
    const host={...state,canAlways:true,canRemember:true,trusted:[{id:'peer',name:'Laptop'}],pending:[{requestId:'r',peerId:'peer',mode:'control'}]}
    const ui=panel(host,[],'1')
    await ui.buttons.get('永久控制').onClick()
    expect(ui.payloads).toEqual([{requestId:'r',sourceId:'1',mode:'control',remember:'permanent'}])
    expect(ui.buttons.has('允许 8 小时只看')).toBe(true)
    const view=panel({...host,pending:[{...host.pending[0],mode:'view'}]},[],'1')
    expect(view.buttons.has('永久控制')).toBe(false)
    expect(view.buttons.has('永久只看')).toBe(true)
    expect(panel({...host,canAlways:false},[],'1').buttons.has('永久只看')).toBe(false)
    const granted=panel({...host,direct:{peerId:'peer',source:{name:'Monitor'},mode:'view',expiresAt:null}})
    expect(granted.tree).toContain('永久 · 直到撤销')
    expect(granted.tree).not.toContain('1970')
  })
  it('checks macOS permissions without starting capture or requesting control',async()=>{
    const mac=panel({...state,platform:'darwin',native:{canHost:true}})
    await mac.buttons.get('检查 Mac 权限').onClick()
    expect(mac.calls).toEqual(['nativeStatus'])
    expect(panel({...state,platform:'win32'}).buttons.has('检查 Mac 权限')).toBe(false)
  })
  it('gates control requests on both handshakes',()=>{
    const viewing={sessionId:'s',mode:'view'}
    const opened=panel({...state,viewing,presentation:'native'})
    expect(opened.tree).toContain('画面已在独立窗口打开')
    expect(opened.tree).not.toContain('ddl-frame\"')
    expect(opened.buttons.has('弹出到独立窗口')).toBe(false)
    const linked={...state,connected:true,connectionKind:'incoming-stream',devices:[{id:'peer',trusted:true}]}
    expect(panel(linked).buttons.get('请求控制').disabled).toBe(true)
    expect(panel({...linked,stream:{ready:true}}).buttons.get('请求控制').disabled).toBe(false)
  })
})
