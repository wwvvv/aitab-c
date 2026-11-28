import {readFile,lstat,realpath,stat} from 'node:fs/promises'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {nativeIconComponents} from '../src/app-icons.mjs'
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

export const ITAB_PUBLIC_ICON_ARCHIVE_SHA256='d63832f66d8793b055c2e4b6be4f5d12914a785f580073d238b61c32d61b6092'
function tarText(header,start,length){const value=header.subarray(start,start+length).toString('utf8'),nul=value.indexOf('\0');return (nul<0?value:value.slice(0,nul)).trim()}
function tarOctal(header,start,length){const value=tarText(header,start,length);if(!/^[0-7]+$/.test(value))fail('ICON_ARCHIVE_INVALID');return Number.parseInt(value,8)}

export async function readIconDeliveryArchive(archivePath,origin=''){
 if((await stat(archivePath)).size!==80_120_175)fail('ICON_ARCHIVE_SIZE_INVALID')
 const compressed=await readFile(archivePath)
 if(sha(compressed)!==ITAB_PUBLIC_ICON_ARCHIVE_SHA256)fail('ICON_ARCHIVE_HASH_MISMATCH')
 const tar=gunzipSync(compressed,{maxOutputLength:100_000_000}),rawFiles=new Map()
 let offset=0
 while(offset+512<=tar.length){
  const header=tar.subarray(offset,offset+512)
  if(header.every(byte=>byte===0))break
  const stored=tarOctal(header,148,8),check=Buffer.from(header);check.fill(0x20,148,156)
  if(check.reduce((sum,byte)=>sum+byte,0)!==stored)fail('ICON_ARCHIVE_INVALID')
  const name=tarText(header,0,100),prefix=tarText(header,345,155),full=prefix?prefix+'/'+name:name
  if(full!==name||!['manifest.json'].includes(name)&&!/^files\/[a-f0-9]{32}\.(?:svg|png|jpg|jpeg|webp|gif|ico)$/.test(name))fail('ICON_ARCHIVE_PATH_INVALID')
  if(!['\0','0'].includes(String.fromCharCode(header[156])))fail('ICON_ARCHIVE_TYPE_INVALID')
  const size=tarOctal(header,124,12),start=offset+512,end=start+size
  if(!Number.isSafeInteger(size)||size<0||end>tar.length||rawFiles.has(name))fail('ICON_ARCHIVE_INVALID')
  rawFiles.set(name,tar.subarray(start,end));offset=start+Math.ceil(size/512)*512
 }
 const manifestBytes=rawFiles.get('manifest.json')
 if(!manifestBytes)fail('ICON_ARCHIVE_MANIFEST_MISSING')
 const manifest=JSON.parse(manifestBytes.toString('utf8'))
 if(!manifest||typeof manifest!=='object'||Array.isArray(manifest)||Object.getPrototypeOf(manifest)!==Object.prototype)fail('ICON_MANIFEST_INVALID')
 const entries=Object.entries(manifest),files=new Map()
 if(entries.length!==rawFiles.size-1||!entries.length)fail('ICON_ARCHIVE_FILE_SET_MISMATCH')
 let totalBytes=0
 for(const [url,name]of entries){
  if(!mirrorableUrl.test(url.replace(/ /g,'%20'))||typeof name!=='string'||!/^[a-f0-9]{32}\.(?:svg|png|jpg|webp|gif|ico)$/.test(name)||name.split('.')[0]!==sha(url).slice(0,32)||files.has(name))fail('ICON_MANIFEST_INVALID')
  const bytes=rawFiles.get('files/'+name)
  if(!bytes||classifyIcon(bytes)!==name.split('.').pop())fail('ICON_CONTENT_INVALID')
  const brand=legacyBrand.get(url),delivered=brand?await readFile(new URL('../../../../artifacts/branding/'+brand,import.meta.url)):bytes
  files.set(name,delivered);totalBytes+=delivered.length
 }
 const mirror=createIconMirror({manifest,directory:path.dirname(archivePath),origin,blobs:files})
 return {manifestBytes,files,mirror,summary:{manifestSHA256:sha(manifestBytes),files:files.size,bytes:totalBytes}}
}

export const NATIVE_APP_ASSETS_ARCHIVE_SHA256='2913647653e177f55644e4ed3ed3765e9ba1c659f41cbeab0ed1c617b4d9fa0b'
export async function readNativeAppAssetsArchive(archivePath){
 if((await stat(archivePath)).size!==35_830_807)fail('NATIVE_ASSETS_ARCHIVE_SIZE_INVALID')
 const compressed=await readFile(archivePath)
 if(sha(compressed)!==NATIVE_APP_ASSETS_ARCHIVE_SHA256)fail('NATIVE_ASSETS_ARCHIVE_HASH_MISMATCH')
 const tar=gunzipSync(compressed,{maxOutputLength:50_000_000}),rawFiles=new Map()
 let offset=0
 while(offset+512<=tar.length){
  const header=tar.subarray(offset,offset+512)
  if(header.every(byte=>byte===0))break
  const check=Buffer.from(header),stored=tarOctal(header,148,8);check.fill(0x20,148,156)
  if(check.reduce((sum,byte)=>sum+byte,0)!==stored)fail('NATIVE_ASSETS_ARCHIVE_INVALID')
  const name=tarText(header,0,100),prefix=tarText(header,345,155),full=prefix?prefix+'/'+name:name
  if(full!==name||!/^native-(?:icons|covers)\/(?:manifest\.json|[A-Za-z0-9_./-]+)$/.test(name)||name.includes('..'))fail('NATIVE_ASSETS_ARCHIVE_PATH_INVALID')
  if(!['\0','0'].includes(String.fromCharCode(header[156])))fail('NATIVE_ASSETS_ARCHIVE_TYPE_INVALID')
  const size=tarOctal(header,124,12),start=offset+512,end=start+size
  if(!Number.isSafeInteger(size)||size<0||end>tar.length||rawFiles.has(name))fail('NATIVE_ASSETS_ARCHIVE_INVALID')
  rawFiles.set(name,tar.subarray(start,end));offset=start+Math.ceil(size/512)*512
 }
 const parse=name=>{const bytes=rawFiles.get(name);if(!bytes)fail('NATIVE_ASSETS_MANIFEST_MISSING');return JSON.parse(bytes.toString('utf8'))}
 const iconManifest=parse('native-icons/manifest.json'),coverManifest=parse('native-covers/manifest.json')
 if(iconManifest.provider!=='openai-codex'||iconManifest.model!=='gpt-image-2-codex'||coverManifest.provider!=='openai-codex'||coverManifest.model!=='gpt-image-2-codex')fail('NATIVE_ASSETS_PROVENANCE_INVALID')
 if(Object.keys(iconManifest.icons||{}).length!==nativeIconComponents.length||Object.keys(coverManifest.covers||{}).length!==nativeIconComponents.length||rawFiles.size!==2+nativeIconComponents.length*3)fail('NATIVE_ASSETS_FILE_SET_MISMATCH')
 const icons=new Map(),covers=new Map(),expected=new Set(['native-icons/manifest.json','native-covers/manifest.json'])
 for(const component of nativeIconComponents){
  const icon=iconManifest.icons[component],cover=coverManifest.covers[component]
  if(!icon||icon.file!==`${component}/${component.toLowerCase()}.png`||icon.webp!==`${component}/tmp/work/${component}.webp`||!cover||cover.file!==`${component}.webp`)fail('NATIVE_ASSETS_MANIFEST_INVALID')
  for(const [rel,digest,target,root] of [[icon.file,icon.sha256,icons,'native-icons'],[icon.webp,icon.webpSha256,icons,'native-icons'],[cover.file,cover.sha256,covers,'native-covers']]){
   const name=`${root}/${rel}`,bytes=rawFiles.get(name)
   if(!bytes||!/^[a-f0-9]{64}$/.test(digest||'')||sha(bytes)!==digest)fail('NATIVE_ASSET_HASH_MISMATCH')
   expected.add(name);target.set(rel,bytes)
  }
 }
 if(expected.size!==rawFiles.size||[...rawFiles.keys()].some(name=>!expected.has(name)))fail('NATIVE_ASSETS_FILE_SET_MISMATCH')
 return {iconManifest,coverManifest,icons,covers}
}
