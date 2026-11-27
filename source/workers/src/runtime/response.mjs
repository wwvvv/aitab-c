import {needsIframeOnlyRedirect, runtimeHeaders, runtimeOrigin, topLevelRedirect} from './domain.mjs';

// The asset reader owns release/preview authorization. Never forward the host's
// cookies or use its SPA/static-assets fallback to serve a missing package.
export async function runtimeResponse(request, env, readAsset) {
  const url = new URL(request.url);
  if (url.origin !== runtimeOrigin(env)) throw new Error('Runtime origin mismatch');
  if (needsIframeOnlyRedirect(request)) return topLevelRedirect(env);
  const allowed = request.method === 'GET' || request.method === 'HEAD';
  const asset = allowed ? await readAsset(url.pathname) : null;
  const headers = new Headers(runtimeHeaders(env, {staticFile: Boolean(asset)}));
  headers.set('Cache-Control', 'no-store');
  if (asset) headers.set('Content-Type', asset.type);
  return new Response(request.method === 'HEAD' ? null : asset?.body, {status: allowed ? (asset ? 200 : 404) : 405, headers});
}
