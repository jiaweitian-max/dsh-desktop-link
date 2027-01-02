import { describe, expect, it } from 'vitest'
import { EventEmitter } from 'node:events'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { PassThrough } from 'node:stream'
import { connectViewerPipe, type ViewerEvents } from '../src/host/viewer-window.js'

function setup(){
  const controller=new AbortController(), closed:boolean[]=[], focus:boolean[]=[], inputs:unknown[]=[], sent:any[]=[]
  const events:ViewerEvents={closed:v=>closed.push(v),focus:v=>focus.push(v),input:v=>inputs.push(v)}
  const child=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),stderr:new PassThrough(),kill(){return true}})
  child.stdin.setEncoding('utf8').on('data',(line:string)=>sent.push(JSON.parse(line)))
  const write=(v:unknown)=>child.stdout.write(JSON.stringify(v)+'\n')
  const window=connectViewerPipe(child as unknown as ChildProcessWithoutNullStreams,events,controller.signal)
  return {window,write,child,sent,inputs,closed,focus,controller}
}
describe('private native viewer pipe',()=>{
  it('keeps only the latest waiting frame and gates input on ACK and focus',async()=>{
    const mock=setup();mock.write({type:'ready'});const viewer=await mock.window
    const input={type:'input',event:{type:'key',code:'KeyA',down:true}}
    mock.write({type:'focus',focused:true});mock.write(input);expect(mock.inputs).toHaveLength(0)
    const base={width:5,height:4,bytes:Buffer.from([255,216,255,217])}
    for(const sequence of [1,2,3,2])viewer.frame({...base,sequence})
    expect(mock.sent.map(v=>v.sequence)).toEqual([1])
    mock.write({type:'frameAck',sequence:1});expect(mock.sent.map(v=>v.sequence)).toEqual([1,3])
    mock.write(input);mock.write({type:'focus',focused:false});mock.write(input)
    expect(mock.inputs).toEqual([input.event]);expect(mock.focus).toEqual([true,false])
    mock.write({type:'frameAck',sequence:3});mock.write({type:'close'});mock.child.emit('close')
    expect(mock.closed).toEqual([false]);expect(mock.sent.at(-1)).toEqual({type:'close'})
  })
  it('rejects an over-limit output and never delivers it to the runtime',async()=>{
    const mock=setup();mock.write({type:'ready'});await mock.window
    mock.child.stdout.write('x'.repeat(1025));mock.child.emit('close')
    expect(mock.closed).toEqual([true]);expect(mock.inputs).toEqual([])
  })
  it('cancels a pending window without reporting a user stop',async()=>{
    const mock=setup();mock.controller.abort();mock.child.emit('close')
    await expect(mock.window).rejects.toThrow(/before it was ready/);expect(mock.closed).toEqual([])
  })
})
