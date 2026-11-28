import {hostOrigin,needsIframeOnlyRedirect,runtimeHeaders,runtimeOrigin,topLevelRedirect} from './domain.mjs';
import {redeemPrivateLaunch,resolvePrivateFile} from '../pg/private-runtime.mjs';

const secretShape=/^[A-Za-z0-9_-]{43}$/;
const cookieName='__Secure-aitab_run';
const fileRoute=/^\/run\/([A-Za-z0-9_-]{43})\/([a-z][a-z0-9.-]{2,95})\/(\d+\.\d+\.\d+)\/(.*)$/u;
function cookieFrom(request) {
  const copies=(request.headers.get('Cookie')||'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(cookieName+'='));
  const value=copies.length===1 && copies[0].slice(cookieName.length+1);
  return typeof value==='string' && secretShape.test(value) ? value : null;
}

export async function privateDelivery(request,env) {
  const url=new URL(request.url);
  if(url.origin!==runtimeOrigin(env)) throw Error('Runtime origin mismatch');
  const headers=new Headers(runtimeHeaders(env));
  headers.set('Cache-Control','private, no-store');
  const reply=status=>new Response(null,{status,headers});
  if(url.pathname==='/run/bootstrap') {
    if(request.method!=='POST' || request.headers.get('Origin')!==hostOrigin(env) || request.headers.get('Sec-Fetch-Dest')!=='iframe') return reply(403);
    if(request.headers.get('Content-Type')?.split(';')[0]!=='application/x-www-form-urlencoded') return reply(415);
    const body=new URLSearchParams(await request.text());
    const id=body.get('launchId'),secret=body.get('bootstrapSecret');
    if(!secretShape.test(id||'') || !secretShape.test(secret||'')) return reply(403);
    const grant=await redeemPrivateLaunch(env,{launchId:id,bootstrapSecret:secret});
    if(!grant) return reply(403);
    const path=`/run/${id}/${grant.appId}/${grant.version}/`;
    const seconds=Math.floor((Date.parse(grant.expiresAt)-Date.now())/1000);
    if(!(seconds>0)) return reply(403);
    headers.set('Set-Cookie',`${cookieName}=${grant.cookieSecret}; Path=${path}; Secure; HttpOnly; SameSite=None; Partitioned; Max-Age=${seconds}`);
    headers.set('Location',path);
    return reply(303);
  }
  if(needsIframeOnlyRedirect(request)) {
    const redirect=topLevelRedirect(env);headers.set('Location',redirect.headers.get('Location'));return reply(302);
  }
  if(!['GET','HEAD'].includes(request.method)) return reply(405);
  const match=fileRoute.exec(url.pathname),cookieSecret=cookieFrom(request);
  if(!match || !cookieSecret) return reply(403);
  const [,launchId,appId,version,raw]=match;
  let path;
  try {path=decodeURIComponent(raw);} catch {return reply(404);}
  if(/%(2f|5c)/i.test(raw)||/[%\\\x00-\x1f\x7f]/.test(path)||(path && path.split('/').some(s=>!s || s==='.' || s==='..'))) return reply(404);
  const grant=await resolvePrivateFile(env,{launchId,appId,version,cookieSecret});
  if(!grant) return reply(403);
  const key=grant.prefix+(path || grant.entry);
  const object=await (request.method==='HEAD'?env.PRIVATE_FILES.head(key):env.PRIVATE_FILES.get(key));
  if(!object) return reply(404);
  headers.set('Content-Type',object.httpMetadata?.contentType || 'application/octet-stream');
  // Never set credentialed CORS or expose the cookie to iframe JavaScript.
  headers.set('Access-Control-Allow-Origin','*');
  return new Response(request.method==='HEAD'?null:object.body,{headers});
}
