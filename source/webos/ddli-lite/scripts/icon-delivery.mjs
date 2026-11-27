import {readFile,lstat,realpath} from 'node:fs/promises'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {createIconMirror,classifyIcon,mirrorableUrl} from '../src/itab-icons.mjs'
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const fail=code=>{throw Error(code)}
// Preserve old bookmark URLs and content types across Workers, Makers and VPS.
const legacyBrand=new Map([
 ['https://files.itab.link/icons/itab.svg','aitab.svg'],
 ['https://files.itab.link/itab.link/logo/avatar.png?x-oss-process=image/resize,limit_1,w_40,h_40/quality,q_92/format,webp','aitab-64.webp'],
 ['https://files.itab.link/blog/avatar/default-avatar.png?x-oss-process=image/resize,limit_1,w_90,h_90/quality,q_92','aitab-192.png'],
])
async function readRegular(root,relative){
 const file=path.resolve(root,relative)
 if(!file.startsWith(root+path.sep)||await realpath(file)!==file||!(await lstat(file)).isFile())fail('ICON_SOURCE_INDIRECT')
 return readFile(file)
}
// Only the manifest and its reviewed raster/SVG references are eligible; no directory copy.
export async function readIconDelivery(directory,origin){
 const root=await realpath(directory),manifestBytes=await readRegular(root,'manifest.json')
 const manifest=JSON.parse(manifestBytes.toString('utf8'))
 if(!manifest||typeof manifest!=='object'||Array.isArray(manifest)||Object.getPrototypeOf(manifest)!==Object.prototype)fail('ICON_MANIFEST_INVALID')
 const entries=Object.entries(manifest),files=new Map()
 if(!entries.length)fail('ICON_MANIFEST_EMPTY')
 let totalBytes=0
 for(const [url,name]of entries){
  if(!mirrorableUrl.test(url.replace(/ /g,'%20'))||typeof name!=='string'||!/^[a-f0-9]{32}\.(?:svg|png|jpg|webp|gif|ico)$/.test(name)||
    name.split('.')[0]!==sha(url).slice(0,32)||files.has(name))fail('ICON_MANIFEST_INVALID')
  const bytes=await readRegular(root,'files/'+name)
  if(classifyIcon(bytes)!==name.split('.').pop())fail('ICON_CONTENT_INVALID')
  const brand=legacyBrand.get(url),delivered=brand?await readFile(new URL('../../../../artifacts/branding/'+brand,import.meta.url)):bytes
  files.set(name,delivered);totalBytes+=delivered.length
 }
 const mirror=createIconMirror({manifest,directory:root,origin})
 return {manifestBytes,files,mirror,summary:{manifestSHA256:sha(manifestBytes),files:files.size,bytes:totalBytes}}
}
