import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { publicModule, publicSourcePins, publicDigest } from '../../ddli-makers/public-module.mjs'
const source=new URL('../../itab-probe/',import.meta.url),output=new URL('../src/public-native/',import.meta.url)
await mkdir(output,{recursive:true})
for(const [name,digest] of Object.entries(publicSourcePins)){
  const bytes=await readFile(new URL(name,source))
  if(publicDigest(bytes)!==digest)throw Error('Public source changed: '+name)
  if(name!=='bridge.mjs')await writeFile(new URL(name,output),bytes)
}
let built=publicModule(await readFile(new URL('bridge.mjs',source))).source
const replace=(before,after)=>{if(built.split(before).length!==2)throw Error('Extraction boundary changed');built=built.replace(before,after)}
replace("url.pathname==='/wallpaper/video/list'","['/wallpaper/video/list','/wallpaper/list','/website/list'].includes(url.pathname)")
replace("[...PUBLIC_ENDPOINTS,'/wallpaper/video/list']","[...PUBLIC_ENDPOINTS,'/wallpaper/video/list','/wallpaper/list','/website/list']")
replace("if(path==='/wallpaper/video/list')","if(['/wallpaper/video/list','/wallpaper/list','/website/list'].includes(path))")
replace(
  "typeof row.price === 'number' && Number.isFinite(row.price)",
  "['price','change','changePct'].every(key => row[key] == null ||\n           (typeof row[key] === 'number' && Number.isFinite(row[key])))")
await writeFile(new URL('native.mjs',output),built)
let handler=await readFile(new URL('../../ddli-makers/public-handler.mjs',import.meta.url),'utf8')
handler=handler.replace("origin==='http://127.0.0.1:18128'","origin==='http://127.0.0.1:18138'")
await writeFile(new URL('handler.mjs',output),handler)
await writeFile(new URL('provenance.json',output),JSON.stringify({pins:publicSourcePins,changes:['Allow local18138 and explicitly enabled disposable-test local18139; default production validation unchanged','Add original wallpaper/list and website/list through existing catalog validator','Preserve missing native stock quote fields without coercion']},null,2))
