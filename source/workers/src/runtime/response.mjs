import {needsIframeOnlyRedirect, runtimeHeaders, runtimeOrigin, topLevelRedirect} from './domain.mjs';

// The asset reader owns release/preview authorization. Never forward the host's
// cookies or use its SPA/static-assets fallback to serve a missing package.
export async function runtimeResponse(request, env, readAsset) {
  const url = new URL(request.url);
  if (url.origin !== runtimeOrigin(env)) throw new Error('Runtime origin mismatch');
  if (needsIframeOnlyRedirect(request)) return topLevelRedirect(env);
  const allowed = request.method === 'GET' || request.method === 'HEAD';
  const asset = allowed ? await readAsset(url.pathname) : null;
  // The reader sets reviewPreview only after checking a live reviewer ticket and role.
  // Ordinary releases and creator previews keep the original single host ancestor.
  const policyEnv=asset?.reviewPreview ? {...env,APP_ORIGIN:env.OPEN_REVIEW_ORIGIN} : env;
  if(asset?.reviewPreview && !(policyEnv.APP_ORIGIN==='https://open.aitab.de' ||
    (env.APP_ORIGIN.startsWith('http://') && url.protocol==='http:' && policyEnv.APP_ORIGIN==='http://open.localhost:19444'))) {
    return new Response(null,{status:403,headers:{...runtimeHeaders(env),'Cache-Control':'no-store'}});
  }
  const headers = new Headers(runtimeHeaders(policyEnv, {staticFile: Boolean(asset)}));
  headers.set('Cache-Control', 'no-store');
  if (asset) headers.set('Content-Type', asset.type);
  return new Response(request.method === 'HEAD' ? null : asset?.body, {status: allowed ? (asset ? 200 : 404) : 405, headers});
}

// Insert before the first author element, even when the author omitted <head>.
// Streaming keeps the size of the package HTML out of Worker heap usage.
export function injectPackageSdk(asset) {
  if(!asset?.entry)return asset;
  let inserted=false;
  const script='<script src="/__aitab/sdk.v1.js"></script>';
  const html=new HTMLRewriter().on('*',{element(e){
    if(inserted || e.tagName==='html')return;
    inserted=true;
    if(e.tagName==='head')e.prepend(script,{html:true});
    else e.before(script,{html:true});
  }}).onDocument({end(e){if(!inserted)e.append(script,{html:true});}});
  return {...asset,body:html.transform(new Response(asset.body)).body};
}
