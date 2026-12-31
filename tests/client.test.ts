import {describe,it,expect} from 'vitest'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

function panel(status:any){
  const calls:string[]=[]
  let component:any,locale:any,first=true
  const react={
    createElement:(type:string,props:any,...children:any[])=>({type,props,children}),
    useRef:(current:any)=>({current}),useEffect:()=>{},useCallback:(fn:any)=>fn,
    useState:(initial:any)=>{const value=first?status:initial;first=false;return [value,()=>{}]}
  }
  const ctx={
    effect:(fn:any)=>fn(),locale:{register:(_:string,v:any)=>{locale=v.zh},bind:()=> (key:string)=>locale[key]},
    connection:{rpc:{call:async(_:string,key:string)=>{calls.push(key);return {ok:true,value:status}}}},
    slots:{inject:(_:string,fn:any)=>fn(),register:({name}:any,fn:any)=>{if(name==='main')component=fn}}
  }
  const load=({factory}:any)=>factory(()=>react).apply(ctx)
  runInNewContext(readFileSync('src/client/client.js','utf8'),{window:{__ModuleLoader__:{load}}})
  const tree=component()
  const buttons=new Map<string,any>()
  function visit(node:any){
    if(node?.type==='button')buttons.set(node.children[0],node.props)
    node?.children?.forEach(visit)
  }
  visit(tree)
  return {buttons,calls,tree:JSON.stringify(tree)}
}
const state={version:'0.3.0-preview.3',remote:{connected:true,stream:true,targetName:'Office',transport:'P2P'},endpoint:{enabled:false},stream:{available:true},devices:[]}
describe('Desktop Link panel with simulated DSH hooks',()=>{
  it('renders before first poll, then shows the selected Remote target and uses the stream action',async()=>{
    expect(panel(null).buttons.get('复用 Remote 连接').disabled).toBe(true)
    const ui=panel(state)
    expect(ui.tree).toContain('Office · P2P')
    expect(ui.buttons.get('复用 Remote 连接').disabled).toBe(false)
    await ui.buttons.get('复用 Remote 连接').onClick()
    expect(ui.calls).toEqual(['remote.connect'])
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
  it('gates control requests on both handshakes',()=>{
    const linked={...state,connected:true,connectionKind:'incoming-stream',devices:[{id:'peer',trusted:true}]}
    expect(panel(linked).buttons.get('请求控制').disabled).toBe(true)
    expect(panel({...linked,stream:{ready:true}}).buttons.get('请求控制').disabled).toBe(false)
  })
})
