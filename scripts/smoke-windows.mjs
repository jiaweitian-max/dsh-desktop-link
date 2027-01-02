// Read-only helper process smoke: NEVER start/input/consent/screen capture.
import{spawn}from'node:child_process';import{resolve}from'node:path';import assert from'node:assert/strict'
const binary=resolve('native/bin/win32-x64/desktop-link-helper.dll')
for(const eof of [false,true]){
  const child=spawn('dotnet',[binary],{stdio:['pipe','pipe','pipe'],windowsHide:true});let text='';child.stdout.setEncoding('utf8');child.stdout.on('data',b=>{text+=b;assert(text.length<32768)});child.stderr.on('data',()=>{})
  const result=new Promise((yes,no)=>{child.once('error',no);child.once('exit',code=>yes(code))});
  child.stdin.write(JSON.stringify({id:'status',method:'status',params:{}})+'\n')
  child.stdin.write(JSON.stringify({id:'restore',method:'restore',params:{owner:'0'.repeat(64)}})+'\n')
  child.stdin.write(JSON.stringify({id:'invalid',method:'status',params:{unexpected:true}})+'\n')
  if(eof)child.stdin.end();else child.stdin.write(JSON.stringify({id:'shutdown',method:'shutdown',params:{}})+'\n')
  const timeout=setTimeout(()=>child.kill(),10000)
  const code=await result;clearTimeout(timeout);assert.equal(code,0,'Helper must exit cleanly on shutdown/EOF')
  const messages=text.trim().split('\n').filter(Boolean).map(x=>JSON.parse(x));
  const status=messages.find(x=>x.id==='status');assert.equal(status?.ok,true);assert.equal(status.value.platform,'win32');assert.equal(status.value.capturing,false);assert.equal(status.value.directAccess,true);assert.equal(status.value.permanentAccess,true)
  const restore=messages.find(x=>x.id==='restore');assert.equal(restore.ok,true);assert.equal(restore.value,null)
  assert.equal(messages.find(x=>x.id==='invalid')?.ok,false);assert(!messages.some(x=>x.event==='frame'))
}
console.log('Windows read-only helper smoke passed: status, strict params, shutdown, stdin EOF; no start/input/display reads.')
