import {createAdminApi} from './pg/admin-router.mjs';
import {resolveActor, can} from './pg/rbac.mjs';
import {verifyAccessJwt} from './security/access.mjs';
import {isAllowedOrigin} from './security/cors.mjs';
import {runtimeOrigin} from './runtime/domain.mjs';

const deny = (status=403) => new Response(null,{status,headers:{'Cache-Control':'no-store'}});
// Separate entry and static binding: never fall back to the desktop or its login cookie.
export default {async fetch(request,env) {
  const url=new URL(request.url);
  if(!isAllowedOrigin(env,url.origin,'admin')) return deny();
  if(url.pathname.startsWith('/open/api/v1/')) return createAdminApi({env,csrfSecret:env.CSRF_SECRET})(request);
  if(request.method!=='GET' && request.method!=='HEAD') return deny(405);
  try {
    const actor=await resolveActor(env,await verifyAccessJwt({request,env}));
    if(!can(actor.roles,'admin.app.review')&&!can(actor.roles,'admin.publish.control')) return deny();
  } catch {return deny();}
  if(url.pathname==='/dashboard/'||url.pathname==='/dashboard')url.pathname='/dashboard/index.html';
  const asset=await env.ASSETS.fetch(new Request(url,{method:request.method,redirect:'manual'}));
  const headers=new Headers(asset.headers);
  headers.set('Cache-Control','private, no-store');
  headers.set('Referrer-Policy','no-referrer');
  headers.set('X-Content-Type-Options','nosniff');
  headers.set('Content-Security-Policy',`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-src ${runtimeOrigin(env)}; frame-ancestors 'none'; base-uri 'none'; object-src 'none'`);
  return new Response(asset.body,{status:asset.status,headers});
}};
