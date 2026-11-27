// Runtime origin stand-in for P4 isolation checks.
//
// Serves the app frame from a second port so the browser-side boundary can be
// exercised while the real runtime domain waits on G07. The policy headers are
// the point: a frame may only be embedded by the host origin, and the page has
// no session cookie of its own.
//
// Usage: node tools/p4-run-origin.mjs [--port 18288] [--host http://127.0.0.1:18287]
import {createServer} from 'node:http';

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? fallback : argv[i + 1];
};

const port = Number(arg('port', '18288'));
const hostOrigin = arg('host', 'http://127.0.0.1:18287');

const page = (appId) => `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><title>${appId}</title></head>
<body><div id="root" data-app="${appId}"></div>
<script>
const appId = document.getElementById('root').dataset.app;
// The frame announces itself once and waits for the host to hand it a nonce.
window.parent.postMessage({type: 'aitab.frame.ready', appId}, ${JSON.stringify(hostOrigin)});
</script>
</body></html>`;

const server = createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${port}`);

  if (url.pathname === '/healthz') {
    res.writeHead(200, {'Content-Type': 'application/json'});
    res.end('{"ok":true,"origin":"runtime"}');
    return;
  }

  // Any other path is an app frame. The id is the first segment.
  const appId = decodeURIComponent(url.pathname.split('/').filter(Boolean)[0] || 'unknown');
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    // Only the host may embed this frame. Not the runtime origin itself, and not
    // any other site, so a cloned page cannot wrap a real app.
    'Content-Security-Policy': `frame-ancestors ${hostOrigin}`,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    // No Set-Cookie: the runtime origin never receives the platform session.
    'Cache-Control': 'no-store',
  });
  res.end(page(appId));
});

server.listen(port, '127.0.0.1', () => {
  console.log(JSON.stringify({listening: `http://127.0.0.1:${port}`, frameAncestors: hostOrigin}));
});
