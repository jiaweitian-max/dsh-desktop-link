import{describe,it,expect,afterEach}from'vitest'
import{mkdtemp,mkdir,writeFile,rm}from'node:fs/promises'
import{join,resolve}from'node:path'
import{pathToFileURL}from'node:url'
import{tmpdir}from'node:os'
import{helperPath,inspectNative,nativePackageRoot}from'../src/host/native-platform.js'
const dirs:string[]=[];afterEach(async()=>{for(const d of dirs.splice(0))await rm(d,{recursive:true,force:true})})
describe('platform selection only; never launches a native desktop helper',()=>{
  it('resolves the package root in source, emitted modules and self-contained install bundle',()=>{
    const root=resolve('fixture');for(const file of ['src/host/native-client.ts','dist/host/native-client.js','dist/main.js'])expect(nativePackageRoot(pathToFileURL(join(root,file)).href)).toBe(root)
  })
  it('selects a separate Windows DLL and retains macOS universal helper',()=>{
    expect(helperPath('root','win32','x64')).toContain('win32-x64');expect(helperPath('root','darwin','arm64')).toMatch(/desktop-link-helper$/)
    expect(helperPath('root','win32','arm64')).toBeUndefined();expect(helperPath('root','linux','x64')).toBeUndefined()
  })
  it('does not claim missing or fake native files support hosting',async()=>{
    const root=await mkdtemp(join(tmpdir(),'desktop-platform-'));dirs.push(root)
    const c=await inspectNative(root,'darwin','x64');expect(c.canView).toBe(true);expect(c.canHost).toBe(false);expect(c.reason).toMatch(/missing/)
    await mkdir(join(root,'native/bin'),{recursive:true});await writeFile(join(root,'native/bin/desktop-link-helper'),'not a binary')
    expect((await inspectNative(root,'darwin','x64')).helperAvailable).toBe(false)
  })
})
