import {createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto'

const fields=['content-type','origin','cookie','x-dtab-client','x-dtab-csrf','sec-fetch-site']
const digest=value=>createHash('sha256').update(value).digest('hex')
const validKey=key=>typeof key==='string'&&/^[a-f0-9]{64}$/.test(key)
const canonical=({method,target,headers,body,time,nonce})=>JSON.stringify([
  'ddli-service-v1',method,target,time,nonce,fields.map(name=>headers.get(name)||''),digest(body),
])
export function signServiceRequest({key,method,target,headers,body,now=Date.now(),nonce=randomBytes(16).toString('hex')}){
  if(!validKey(key))throw Error('SERVICE_KEY_INVALID')
  const time=String(Math.floor(now/1000))
  return {'x-ddli-time':time,'x-ddli-nonce':nonce,'x-ddli-signature':createHmac('sha256',Buffer.from(key,'hex')).update(canonical({method,target,headers,body,time,nonce})).digest('hex')}
}
// One process owns the nonce cache. Multiple replicas require shared replay storage.
export function createServiceVerifier({key,clock=Date.now,maxEntries=10000}){
  if(!validKey(key)||!Number.isInteger(maxEntries)||maxEntries<1)throw Error('SERVICE_CONFIG_INVALID')
  const seen=new Map()
  return ({method,target,headers,body})=>{
    const time=headers.get('x-ddli-time'),nonce=headers.get('x-ddli-nonce'),signature=headers.get('x-ddli-signature')
    const now=Math.floor(clock()/1000)
    if(!/^\d{10}$/.test(time||'')||! /^[a-f0-9]{32}$/.test(nonce||'')||! /^[a-f0-9]{64}$/.test(signature||'')||Math.abs(now-Number(time))>30)return false
    const expected=signServiceRequest({key,method,target,headers,body,now:Number(time)*1000,nonce})['x-ddli-signature']
    if(!timingSafeEqual(Buffer.from(expected,'hex'),Buffer.from(signature,'hex')))return false
    for(const [n,expiry]of seen)if(expiry<now)seen.delete(n)
    if(seen.has(nonce)||seen.size>=maxEntries)return false
    seen.set(nonce,Number(time)+30)
    return true
  }
}
export const serviceForwardHeaders=Object.freeze(fields)
