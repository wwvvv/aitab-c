import {createHash} from 'node:crypto'
import {boundedPublicText} from './public-native/public-only-policy.mjs'

const categories=new Set(['bd','fj','lai','miku','mikump','moe','moemp','mp','pc','tx','xhl','ys','ysmp'])
const origin='https://t.alcy.cc'
const maxBytes=2_000_000

async function readList(fetchImpl,category){
  const response=await fetchImpl(`${origin}/img?category=${category}`,{cache:'no-store',redirect:'manual',signal:AbortSignal.timeout(15000)})
  if(!response.ok||response.redirected||!response.body){await response.body?.cancel();throw Error('ALCY_UPSTREAM')}
  const html=await boundedPublicText(response,maxBytes), paths=new Set()
  for(const match of html.matchAll(/\bdata-url\s*=\s*["']([^"']+)["']/gi)){
    const path=match[1], prefix=`/pic/${category}/`
    if(!path.startsWith(prefix))continue
    const encoded=path.slice(prefix.length)
    let name
    try{name=decodeURIComponent(encoded)}catch{continue}
    if(!name||name==='.'||name==='..'||/[\\/\x00-\x1f\x7f?#&]/.test(name)||!(/\.(?:jpe?g|png|webp|gif|avif)$/i.test(name)))continue
    paths.add(prefix+encodeURIComponent(name))
  }
  if(!paths.size)throw Error('ALCY_EMPTY_OR_INVALID')
  return [...paths].sort().map(path=>{
    const raw=origin+path, name=decodeURIComponent(path.slice(path.lastIndexOf('/')+1))
    return {_id:createHash('sha256').update(raw).digest('hex').slice(0,24),name,raw,thumb:raw+'?w=480'}
  })
}

function parseQuery(params){
  if([...params.keys()].some(key=>!['category','page','size'].includes(key))||['category','page','size'].some(key=>params.getAll(key).length>1))throw Error('ALCY_QUERY')
  const category=params.get('category')??'pc', pageText=params.get('page')??'1', sizeText=params.get('size')??'24'
  if(!categories.has(category)||!/^\d{1,6}$/.test(pageText)||!/^\d{1,3}$/.test(sizeText))throw Error('ALCY_QUERY')
  const page=Number(pageText),size=Number(sizeText)
  if(page<1||size<1||size>100)throw Error('ALCY_QUERY')
  return {category,page,size}
}

export function createAlcyWallpapers({fetchImpl=globalThis.fetch}={}){
  return {validate:parseQuery,async get(params){
      const {category,page,size}=parseQuery(params)
      const items=await readList(fetchImpl,category)
      return {code:200,data:items.slice((page-1)*size,page*size),page,size,count:items.length,pages:Math.ceil(items.length/size)}
  }}
}
