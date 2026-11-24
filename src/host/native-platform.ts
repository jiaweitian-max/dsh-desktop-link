import { resolve,join,dirname,basename } from 'node:path'
import { access, readFile } from 'node:fs/promises'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {fileURLToPath} from 'node:url'
export function nativePackageRoot(moduleURL:string):string{
  const directory=dirname(fileURLToPath(moduleURL))
  // Source/per-module development builds sit at src/host or dist/host; the
  // self-contained install Host bundle sits directly at dist/main.js.
  return basename(directory)==='dist'?resolve(directory,'..'):resolve(directory,'../..')
}
export interface NativeCapability { platform:string; architecture:string; helperAvailable:boolean; canView:boolean; canHost:boolean; canControl:boolean; minimumOS?:string; reason?:string }
export function helperPath(root:string,platform=process.platform,arch=process.arch):string|undefined {
  if(platform==='darwin'&&['arm64','x64'].includes(arch))return resolve(root,'native/bin/desktop-link-helper')
  if(platform==='win32'&&arch==='x64')return resolve(root,'native/bin/win32-x64/desktop-link-helper.dll')
  return undefined
}
export async function windowsRuntime():Promise<string|undefined>{
  const candidates=[process.env.DOTNET_ROOT,...(process.env.PATH??'').split(';'),'C:\\Program Files\\dotnet'].filter((x):x is string=>!!x)
  for(const dir of candidates){const command=join(dir,'dotnet.exe');try{
    const {stdout}=await promisify(execFile)(command,['--list-runtimes'],{windowsHide:true,timeout:5000,maxBuffer:8192})
    if(/^Microsoft.WindowsDesktop.App 8\.[0-9]+\.[0-9]+ /m.test(stdout))return command
  }catch{}}
  return undefined
}
export async function inspectNative(root:string,platform=process.platform,arch=process.arch):Promise<NativeCapability>{
  const binary=helperPath(root,platform,arch),minimumOS=platform==='win32'?'Windows 10 2004+ x64 / .NET 8 Windows Desktop runtime':platform==='darwin'?'macOS 14+':undefined
  let available=false,runtime=true
  if(binary)try{await access(binary);const bytes=await readFile(binary);available=platform==='win32'?bytes[0]===0x4d&&bytes[1]===0x5a:bytes.subarray(0,4).toString('hex')==='cafebabe'||['cffaedfe','cefaedfe'].includes(bytes.subarray(0,4).toString('hex'));}catch{}
  if(platform==='win32'&&process.platform==='win32')runtime=!!await windowsRuntime()
  return {platform,architecture:arch,helperAvailable:available,canView:true,canHost:available&&runtime,canControl:available&&runtime,minimumOS,
    reason:!binary?'No native backend for this platform/architecture':!available?'Native helper is missing or invalid; install a complete precompiled Desktop Link test package':!runtime?'Missing .NET 8 Windows Desktop x64 runtime; install it explicitly, then restart DSH':undefined}
}
