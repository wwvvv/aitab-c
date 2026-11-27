// Shared route and size contracts are also consumed by the independent API.
export {JSON_RESPONSE_LIMIT,FILE_RESPONSE_LIMIT,MULTIPART_REQUEST_LIMIT,LEGACY_REQUEST_LIMIT,
  componentRoute,canonicalTransportPath,requestBodyLimit,responseBodyLimit} from './cloud-routes.mjs'

export function transportResponseHeaders(response){
  const out=new Headers({'cache-control':'no-store','x-content-type-options':'nosniff'})
  for(const name of ['content-type','content-disposition'])if(response.headers.has(name))out.set(name,response.headers.get(name))
  for(const cookie of response.headers.getSetCookie()){
    if(!cookie.startsWith('ddli_web_token=')||/;\s*domain=/i.test(cookie))throw Error('COOKIE_SCOPE_INVALID')
    const path=/;\s*path=([^;]+)/i.exec(cookie)?.[1]
    if(path!=='/dtab'&&!(path==='/'&&cookie.startsWith('ddli_web_token=;')&&/;\s*max-age=0(?:;|$)/i.test(cookie)))throw Error('COOKIE_SCOPE_INVALID')
    out.append('set-cookie',cookie)
  }
  return out
}
// Only validated site-setting links may leave the API as redirects. Never follow
// them server-side, copy response bodies/cookies or forward signed headers.
export function siteRedirectHeaders(path,method,response){
  if(response.status!==302||!['GET','HEAD'].includes(method)||!['/dtab/site/help','/dtab/site/contact'].includes(path))throw Error('REDIRECT_REJECTED')
  const location=response.headers.get('location')
  if(!location||location.length>2000||/[\x00-\x20\x7f]/.test(location))throw Error('REDIRECT_REJECTED')
  const target=new URL(location)
  if(!['https:','http:'].includes(target.protocol)||target.username||target.password)throw Error('REDIRECT_REJECTED')
  return new Headers({'location':target.href,'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'})
}
