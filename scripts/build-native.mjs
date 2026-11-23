import {spawnSync} from 'node:child_process'
if(process.platform==='win32')await import('./build-windows.mjs')
else if(process.platform==='darwin'){
  const r=spawnSync('swift',['build','--package-path','native','-c','release','--debug-info-format','none'],{stdio:'inherit'})
  if(r.error)throw r.error;if(r.status!==0)process.exit(r.status??1)
}else throw new Error('No native host backend for this platform')
