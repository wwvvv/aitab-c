// Reuse the existing public providers without constructing the legacy identity
// adapter. This mode is explicit and never falls back to a Gotab-backed mode.
export function publicOnlyEnabled(environment=process.env) {
  const value=environment.DDLI_PUBLIC_ONLY
  if(value!==undefined&&!['true','false'].includes(value))throw Error('Invalid public-only mode')
  if(value!=='true')return false
  if(environment.DTAB_CATALOG_MODE!=='native'||environment.GOTAB_API_ORIGIN)throw Error('Public-only service requires native resources and no Gotab origin')
  return true
}
export function publicRequestStatus(request,allowedPaths) {
  const raw=request.url
  if(typeof raw!=='string'||raw.length>8192||!raw.startsWith('/')||raw.startsWith('//')||/[\\\x00-\x20#]/.test(raw))return 400
  let url
  try {url=new URL(raw,'http://localhost')}catch{return 400}
  const pathname=raw.split('?')[0]
  if(url.pathname!==pathname||/%(?:2f|5c|00|25)/i.test(pathname))return 400
  try{decodeURIComponent(pathname)}catch{return 400}
  if(!allowedPaths.has(url.pathname))return 404
  if(!['GET','HEAD'].includes(request.method))return 405
  if(request.headers['content-length']||request.headers['transfer-encoding'])return 400
  if(request.headers.authorization||request.headers.cookie)return 403
  for(const [key] of url.searchParams) {
    if(/token|password|secret|authorization|cookie|owner|account/i.test(key))return 400
    if(url.searchParams.getAll(key).length!==1)return 400
  }
  return 0
}
export async function boundedPublicText(response,limit) {
  if(!Number.isSafeInteger(limit)||limit<1)throw Error('Invalid public response bound')
  if(Number(response.headers.get('content-length'))>limit){await response.body?.cancel();throw Error('Public response exceeds limit')}
  const chunks=[];let size=0
  for await(const chunk of response.body||[]){size+=chunk.length;if(size>limit)throw Error('Public response exceeds limit');chunks.push(chunk)}
  return Buffer.concat(chunks).toString('utf8')
}
