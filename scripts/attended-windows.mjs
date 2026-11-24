// MANUAL attended diagnostics only. Never run as an automated test suite.
// No remote transport claim, no auto-consent, no keyboard/mouse or heartbeats.
// Real JPEG bytes are counted then discarded; never printed, persisted or viewed.
import {spawn} from 'node:child_process'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {randomBytes,createHash} from 'node:crypto'
const args=process.argv.slice(2),mode=args.find(x=>x.startsWith('--mode='))?.slice(7)??'sources',display=args.find(x=>x.startsWith('--display='))?.slice(10)
if(!['sources','cancel','view-timeout','view-local-stop'].includes(mode))throw new Error('Unknown manual test mode')
if(mode!=='sources'&&!/^[0-9]+$/.test(display??''))throw new Error('Choose display metadata first; explicit --display is required')
const helper=resolve(dirname(fileURLToPath(import.meta.url)),'../native/bin/win32-x64/desktop-link-helper.dll')
const child=spawn('dotnet',[helper],{stdio:['pipe','pipe','pipe'],windowsHide:true})
let buffer='',count=0,lastSequence=0,dimensions,stopped,granted=false,closing=false,exitCode,sourceList=[],startError,invalid=false,done
const started=Date.now(),ended=new Promise(r=>done=r)
function call(id,method,params={}){if(!child.stdin.destroyed&&!child.stdin.writableEnded)child.stdin.write(JSON.stringify({id,method,params})+'\n')}
function close(){if(closing)return;closing=true;call('shutdown','shutdown');child.stdin.end()}
child.stderr.on('data',()=>{/* Raw native diagnostics may never reach logs. */})
child.stdout.setEncoding('utf8');child.stdout.on('data',chunk=>{
  buffer+=chunk;if(Buffer.byteLength(buffer)>4*1024*1024){invalid=true;close();return}
  let newline
  while((newline=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,newline);buffer=buffer.slice(newline+1);if(!line)continue
    try{const v=JSON.parse(line)
      if(v.event==='frame'){
        if(!granted||mode==='sources'||mode==='cancel')invalid=true
        const f=v.data;if(!Number.isSafeInteger(f.sequence)||f.sequence<=lastSequence||f.width<1||f.width>1920||f.height<1||f.height>1920||f.mime!=='image/jpeg')invalid=true
        // Content is never written to stdout, a file, DSH history or a model.
        const bytes=Buffer.from(f.base64,'base64');if(bytes.length<4||bytes.length>2*1024*1024||bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217)invalid=true
        count++;lastSequence=f.sequence;dimensions=[f.width,f.height];bytes.fill(0)
        continue
      }
      if(v.event==='stopped'){stopped=typeof v.data?.reason==='string'?v.data.reason:'unknown';close();continue}
      if(v.id==='sources'){
        if(!v.ok){startError=v.error?.code??'sources_failed';close();continue}
        sourceList=v.value.map(s=>({id:s.id,name:s.name,width:s.width,height:s.height}))
        if(mode==='sources'){close();continue}
        if(!sourceList.some(s=>s.id===display)){startError='selected_display_missing';close();continue}
        // Explicitly labelled LOCAL DIAGNOSTIC identity, not an authenticated or
        // pinned Remote peer. A random test fingerprint is shown for UI checking.
        const fingerprint=createHash('sha256').update(randomBytes(32)).digest('hex').toUpperCase()
        call('start','start',{displayId:display,control:false,fps:8,maxWidth:1280,peerName:'LOCAL NATIVE TEST - NOT A REMOTE PEER',peerFingerprint:fingerprint})
      }else if(v.id==='start'){
        if(v.ok)granted=true;else{startError=typeof v.error?.code==='string'?v.error.code:'start_failed';close()}
      }
    }catch{invalid=true;close()}
  }
})
child.once('error',()=>{exitCode='spawn_failed';done()});child.once('exit',code=>{exitCode=code;done()})
// No heartbeat: a locally approved share must expire after the native 5s lease.
// User cancellation or emergency-stop is always available. Absolute watchdog
// sends EOF first and uses forced termination only if graceful shutdown stalls.
const watchdog=setTimeout(()=>close(),75000),forced=setTimeout(()=>{if(child.exitCode===null)child.kill()},80000)
call('sources','sources')
await ended;clearTimeout(watchdog);clearTimeout(forced);buffer=''
if(mode==='sources')console.log(JSON.stringify({tier:'read-only-display-metadata',sources:sourceList,errorCode:startError,exitCode}))
else console.log(JSON.stringify({tier:'attended-native-only-not-remote',mode,display,consentGranted:granted,framesReceived:count,dimensions,stopReason:stopped,startErrorCode:startError,invalidOutput:invalid,exitCode,durationMs:Date.now()-started,heartbeatsSent:0,mouseKeyboardEventsSent:0,framesSaved:0}))
if(exitCode!==0||invalid||mode==='cancel'&&(granted||count>0)||mode==='view-timeout'&&(!granted||count<1||stopped!=='heartbeat_timeout')||mode==='view-local-stop'&&(!granted||count<1||stopped!=='local_stop'))process.exitCode=1
