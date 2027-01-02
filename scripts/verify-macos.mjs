import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')

export async function verifyMacHelper(file,expected){
  const bytes=await readFile(file)
  assert.equal(createHash('sha256').update(bytes).digest('hex'),expected,'Unexpected macOS helper SHA-256')
  assert.equal(bytes.readUInt32BE(0),0xcafebabe,'Expected a universal Mach-O executable')
  assert.equal(bytes.readUInt32BE(4),2)
  const architectures=new Set([0x01000007,0x0100000c])
  for(const pos of [8,28]){
    const cpu=bytes.readUInt32BE(pos),offset=bytes.readUInt32BE(pos+8),size=bytes.readUInt32BE(pos+12)
    assert(architectures.delete(cpu),'Expected distinct Intel and Apple Silicon slices')
    assert(offset>=48&&size>=32&&offset+size<=bytes.length)
    const slice=bytes.subarray(offset,offset+size)
    assert.equal(slice.readUInt32LE(0),0xfeedfacf)
    assert.equal(slice.readUInt32LE(4),cpu)
    assert.equal(slice.readUInt32LE(12),2,'Expected an executable')
    let signed=false,macOS=false
    for(let count=slice.readUInt32LE(16),at=32;count>0;count--){
      const cmd=slice.readUInt32LE(at),length=slice.readUInt32LE(at+4)
      assert(length>=8&&at+length<=size)
      if(cmd===0x1d){
        const sig=slice.readUInt32LE(at+8)
        signed=sig+slice.readUInt32LE(at+12)<=size&&slice.readUInt32BE(sig)===0xfade0cc0
      }
      if(cmd===0x32)macOS=slice.readUInt32LE(at+8)===1&&slice.readUInt32LE(at+12)===0x000e0000
      at+=length
    }
    assert(signed&&macOS,'Expected an embedded signature and macOS 14 deployment target')
  }
}

export async function verifyMacPackage(pkg){
  const pin=JSON.parse(await readFile(resolve(root,'native/macos-release.json'),'utf8'))
  const manifest=JSON.parse(await readFile(resolve(pkg,'package.json'),'utf8'))
  assert.equal(pin.version,manifest.version)
  for(const name of ['desktop-link-helper','desktop-link-helper-universal']){
    await verifyMacHelper(resolve(pkg,'native/bin',name),pin.sha256)
  }
  await verifyMacHelper(resolve(pkg,'native/bin/desktop-link-viewer'),pin.viewerSha256)
  console.log('Verified macOS helper and viewer SHA-256, universal Mach-O headers, signature blocks and macOS 14 target.')
}
