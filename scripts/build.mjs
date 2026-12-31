import ts from 'typescript'
import { mkdir, copyFile, access, writeFile, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const config=ts.readConfigFile(resolve(root,'tsconfig.json'),ts.sys.readFile)
if(config.error)throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText,'\n'))
const parsed=ts.parseJsonConfigFileContent({...config.config,include:['src/**/*.ts']},ts.sys,root)
const options={...parsed.options,noEmit:false,outDir:resolve(root,'dist'),rootDir:resolve(root,'src'),sourceMap:true,declaration:true}
const program=ts.createProgram(parsed.fileNames,options)
const errors=ts.getPreEmitDiagnostics(program)
if(errors.length)throw new Error(ts.formatDiagnosticsWithColorAndContext(errors,{getCurrentDirectory:()=>root,getCanonicalFileName:x=>x,getNewLine:()=> '\n'}))
const result=program.emit()
if(result.emitSkipped)throw new Error('TypeScript emit failed')
await mkdir(resolve(root,'dist'),{recursive:true})
const hostEntry=(await readFile(resolve(root,'dist/host/plugin.js'),'utf8')).replaceAll("'./runtime.js'","'./host/runtime.js'").replaceAll("'../core/protocol.js'","'./core/protocol.js'")
await writeFile(resolve(root,'dist/index.js'),hostEntry)
await writeFile(resolve(root,'dist/host-entry.js'),hostEntry)
await writeFile(resolve(root,'dist/main.js'),hostEntry)
await writeFile(resolve(root,'dist/server.js'),'#!/usr/bin/env node\nimport "./server/main.js";\n',{mode:0o755})
await copyFile(resolve(root,'src/client/client.js'),resolve(root,'dist/client.js'))
if(process.platform==='darwin'){
  let native=resolve(root,'native/bin/desktop-link-helper-universal')
  try{await access(native)}catch{native=resolve(root,`native/.build/${process.arch==='arm64'?'arm64':'x86_64'}-apple-macosx/release/desktop-link-helper`)}
  try{await access(native);await mkdir(resolve(root,'native/bin'),{recursive:true});await copyFile(native,resolve(root,'native/bin/desktop-link-helper'))}catch{console.warn('macOS native helper missing: install the complete test package, or build on macOS.')}
}else if(process.platform==='win32'){
  try{await access(resolve(root,'native/bin/win32-x64/desktop-link-helper.dll'))}catch{console.warn('Windows helper missing: build:windows is needed for developer checkouts; end users need the complete precompiled test package.')}
}
await import('./bundle-runtime.mjs')
console.log('Built Desktop Link with Remote stream and optional preview adapters and independent desktop core; no imports from Remote internals or copied credentials.')
