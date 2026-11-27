import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {adaptItabWallpaperGuard,wallpaperGuardModulePath} from '../src/itab-2331-wallpaper-guard.mjs'
import {createIconMirror} from '../src/itab-icons.mjs'

const original=await readFile(new URL('../../../vendor/itab-2.3.31/chunks/main-Cgoff0cd.js',import.meta.url))
const fallback='https://files.itab.link/wallpaper/wallspic/166228.jpg?x-oss-process=image/resize,limit_1,w_2560,h_1440/quality,Q_94/format,webp'
const remote='https://files.itab.link/wallpaper/a.jpeg?x-oss-process=image/resize,limit_1,w_2560'
// Chosen wallpapers are served from this origin, so the guard must see that address.
const localRemote='/aitab-assets/live/wallpaper/a.jpeg?x-oss-process=image/resize,limit_1,w_2560'

// Runs the adapted wallpaper function against a fake element and a fake Image.
function load(source=adaptItabWallpaperGuard(original).toString()){
 const start=source.indexOf('const ddliWallpaperFallback'),end=source.indexOf('class Je extends HTMLElement')
 const probes=[]
 class FakeImage{constructor(){probes.push(this)}}
 const window={Image:FakeImage}
 const apply=new Function('window',source.slice(start,end)+';return Qe')(window)
 const element=()=>{
  const style={backgroundImage:'',background:''}
  return {firstChild:null,removeChild(){},querySelector:()=>null,get style(){return style},
   set style(css){const image=/background-image:url\((.*)\)/.exec(css),plain=/^background:(.*)$/.exec(css);style.backgroundImage=image?`url("${image[1]}")`:'';style.background=plain?plain[1]:''}}
 }
 return {apply,probes,element}
}

test('the adapter only accepts the verified original and its known seam',()=>{
 assert.throws(()=>adaptItabWallpaperGuard(Buffer.from('changed')),/ITAB_WALLPAPER_GUARD_CHANGED/)
 assert.equal(wallpaperGuardModulePath,'/chunks/main-Cgoff0cd.js')
 const adapted=adaptItabWallpaperGuard(original).toString()
 assert.ok(adapted.includes(fallback)); assert.equal(adapted.length>original.length,true)
 // Nothing outside the one function changes.
 const cut=text=>text.slice(0,text.indexOf('const ddliWallpaperFallback')||undefined)
 assert.equal(cut(adapted),original.toString().slice(0,original.toString().indexOf('function Qe(e,t){')))
 assert.equal(adapted.slice(adapted.indexOf('else if(3==t.type)')),original.toString().slice(original.toString().indexOf('else if(3==t.type)')))
})

test('an image that cannot be loaded is replaced by the default wallpaper',()=>{
 const {apply,probes,element}=load(),el=element()
 apply(el,{type:1,src:remote})
 assert.equal(el.style.backgroundImage,`url("${localRemote}")`,'the chosen wallpaper is shown first')
 assert.equal(probes.length,1); assert.equal(probes[0].src,localRemote)
 probes[0].onerror()
 assert.equal(el.style.backgroundImage,`url(${fallback})`)
})

test('an image that loads is left alone',()=>{
 const {apply,probes,element}=load(),el=element()
 apply(el,{type:1,src:remote})
 assert.equal(el.style.backgroundImage,`url("${localRemote}")`); assert.equal(typeof probes[0].onerror,'function')
 assert.equal(el.style.backgroundImage,`url("${localRemote}")`)
})

test('a late failure never overwrites a newer choice',()=>{
 const {apply,probes,element}=load(),el=element()
 apply(el,{type:1,src:remote})
 apply(el,{type:3,src:'linear-gradient(#000,#fff)'})
 probes[0].onerror()
 assert.equal(el.style.backgroundImage,''); assert.equal(el.style.background,'linear-gradient(#000,#fff)')
 apply(el,{type:1,src:remote+'&b=1'}); apply(el,{type:1,src:'https://files.itab.link/wallpaper/b.jpeg'})
 probes[1].onerror()
 assert.equal(el.style.backgroundImage,'url("/aitab-assets/live/wallpaper/b.jpeg")')
 probes[2].onerror()
 assert.equal(el.style.backgroundImage,`url(${fallback})`)
})

test('colors, data addresses and the default itself are never probed',()=>{
 const {apply,probes,element}=load(),el=element()
 for(const wallpaper of [{type:3,src:'#123456'},{type:1,src:'data:image/png;base64,AAAA'},{type:1,src:fallback},{type:1,src:''},{type:1}])apply(el,wallpaper)
 assert.equal(probes.length,0)
})

test('once mirrored, the default wallpaper address points at this site',()=>{
 const name='a'.repeat(32)+'.webp',icons=createIconMirror({manifest:{[fallback]:name},directory:'unused',origin:'http://127.0.0.1:18149'})
 const served=icons.rewriteAssets(new Map([[wallpaperGuardModulePath,adaptItabWallpaperGuard(original)]])).get(wallpaperGuardModulePath).toString()
 const local=`http://127.0.0.1:18149/aitab-assets/${name}`
 assert.ok(served.includes(`const ddliWallpaperFallback="${local}"`))
 const {apply,probes,element}=load(served),el=element()
 apply(el,{type:1,src:remote}); probes[0].onerror()
 assert.equal(el.style.backgroundImage,`url(${local})`)
 apply(el,{type:1,src:local}); assert.equal(probes.length,1,'the local default is not probed again')
})
