import mainWorker from '../../source/workers/src/index.mjs';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.origin !== env.PREVIEW_LISTENER_ORIGIN) return new Response('Not found',{status:404});
    const response = await mainWorker.fetch(request, env, ctx);
    const local = new Response(response.body,response);
    if (local.headers.get('Access-Control-Allow-Origin') === '*') {
      local.headers.delete('Access-Control-Allow-Origin');
      local.headers.append('Vary','Origin');
      const origin=request.headers.get('Origin');
      if (origin===env.APP_ORIGIN || origin===env.APP_RUNTIME_DOMAIN) local.headers.set('Access-Control-Allow-Origin',origin);
    }
    if (env.PREVIEW_LISTENER_ORIGIN===env.APP_RUNTIME_DOMAIN && local.headers.get('Location')==='https://web.aitab.de/') local.headers.set('Location',env.APP_ORIGIN+'/');
    if (env.PREVIEW_LISTENER_ORIGIN===env.APP_ORIGIN && local.headers.get('content-type')?.includes('text/html')) {
      // An additional policy intersects with the desktop's own policy.
      const readerFrames = url.pathname.startsWith('/lightread/') ? ' blob:' : '';
      local.headers.append('Content-Security-Policy',`default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' data: blob:; connect-src 'self' http://127.0.0.1:19000; frame-src 'self' ${env.APP_RUNTIME_DOMAIN}${readerFrames}; worker-src 'self' blob:; form-action 'self'; object-src 'none'`);
    }
    return local;
  }
};
