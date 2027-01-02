import {randomUUID} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {mkdir,writeFile,readFile,access,readdir} from 'node:fs/promises'
import {resolve,dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const csc=join(process.env.WINDIR??'C:\\Windows','Microsoft.NET','Framework64','v4.0.30319','csc.exe')
await access(csc).catch(()=>{throw new Error('Existing C# compiler missing; no SDK is installed automatically.')})
const candidates=[process.env.DOTNET_ROOT,...(process.env.PATH??'').split(';'),'C:\\Program Files\\dotnet'].filter(Boolean)
let dotnet,base,desktop
for(const dir of candidates){try{await access(join(dir,'dotnet.exe'));const core=(await readdir(join(dir,'shared/Microsoft.NETCore.App'))).filter(v=>v.startsWith('8.')).sort().at(-1);const win=(await readdir(join(dir,'shared/Microsoft.WindowsDesktop.App'))).filter(v=>v.startsWith('8.')).sort().at(-1);if(core&&win){dotnet=join(dir,'dotnet.exe');base=join(dir,'shared/Microsoft.NETCore.App',core);desktop=join(dir,'shared/Microsoft.WindowsDesktop.App',win);break}}catch{}}
if(!dotnet)throw new Error('Existing .NET 8 Windows Desktop x64 runtime required. Obtain user confirmation before any runtime installation.')
const out=join(root,'native/bin/win32-x64');await mkdir(out,{recursive:true})
async function compile(files,target,withDesktop){
  const refs=[]
  for(const dir of [base,...(withDesktop?[desktop]:[])])for(const name of await readdir(dir))if(/^(System\.|mscorlib\.|netstandard\.|Microsoft\.Win32\.Registry|Microsoft.CSharp\.).*\.dll$/.test(name)&&!name.includes('.Native.'))refs.push(`/reference:${join(dir,name)}`)
  const args=['/nologo','/nostdlib+','/target:exe','/platform:x64','/optimize+','/debug-','/utf8output','/codepage:65001',`/out:${join(out,target)}`,...refs,...files.map(f=>join(root,'native/windows',f))]
  // Node command lines are bounded on Windows: compiler response file contains
  // only reference/source paths, not user data or credentials.
  const rsp=join(out,'compile.rsp');await writeFile(rsp,args.map(a=>`"${a}"`).join('\n'))
  const r=spawnSync(csc,['/noconfig',`@${rsp}`],{stdio:'inherit',timeout:30000})
  if(r.error)throw r.error;if(r.status!==0)throw new Error(`Windows compile failed (${r.status})`)
}
await compile(['Protocol.cs','ConsentPolicy.cs','Engine.cs','GrantStore.cs','WindowsDesktop.cs','LocalUI.cs','Output.cs','Main.cs'],'desktop-link-helper.dll',true)
await writeFile(join(out,'desktop-link-helper.runtimeconfig.json'),JSON.stringify({runtimeOptions:{tfm:'net8.0',framework:{name:'Microsoft.WindowsDesktop.App',version:'8.0.0'}}})+'\n')
if(process.argv.includes('--test')){
  await compile(['Protocol.cs','ConsentPolicy.cs','Engine.cs','Tests.cs'],'protocol-tests.dll',false)
  await writeFile(join(out,'protocol-tests.runtimeconfig.json'),JSON.stringify({runtimeOptions:{tfm:'net8.0',framework:{name:'Microsoft.NETCore.App',version:'8.0.0'}}})+'\n')
  const r=spawnSync(dotnet,[join(out,'protocol-tests.dll')],{stdio:'inherit',timeout:10000});if(r.error)throw r.error;if(r.status!==0)throw new Error('Pure Windows tests failed')
  await compile(['Protocol.cs','Engine.cs','GrantStore.cs','StoreTests.cs'],'storage-tests.dll',true)
  await writeFile(join(out,'storage-tests.runtimeconfig.json'),await readFile(join(out,'desktop-link-helper.runtimeconfig.json')))
  const slot=randomUUID()
  for(const op of ['write','read']){
    const run=spawnSync(dotnet,[join(out,'storage-tests.dll'),op,slot],{stdio:'inherit',timeout:10000})
    if(run.error)throw run.error
    if(run.status!==0)throw new Error('Windows protected store test failed')
  }
}
console.log('Compiled Windows x64 helper using existing C# compiler and .NET 8 Desktop runtime; no SDK install or screen/input performed.')
