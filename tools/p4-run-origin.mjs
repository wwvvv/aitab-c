// Local HTTP harness for the runtime response path; never serves the host app.
import {createServer} from 'node:http';
import {runtimeResponse} from '../source/workers/src/runtime/response.mjs';
import {framePolicy} from '../source/workers/src/runtime/domain.mjs';

const args = process.argv.slice(2);
const arg = (key, fallback) => args.includes(key) ? args[args.indexOf(key) + 1] : fallback;
const port = Number(arg('--port', 18288));
const host = arg('--host', 'http://127.0.0.1:18287');
const origin = arg('--runtime-domain', `http://127.0.0.1:${port}`);
const env = {APP_ORIGIN: host, APP_RUNTIME_DOMAIN: origin};
const marker = 's2_host_marker';
const scriptPath = '/fixture.reader/1.0.0/probe.js';
const page = '<!doctype html><title>Runtime fixture</title><script defer src="'+scriptPath+'"></script>';
const documentPaths = new Set(['/fixture.reader/1.0.0/', '/fixture.arcade/1.0.0/', '/preview/local-policy-fixture/index.html']);
const sandbox = framePolicy(env).sandbox;
const probe = `let cookieReadable = false, storageBlocked = false;
try { cookieReadable = document.cookie.length > 0; } catch { /* opaque origin */ }
try { void localStorage.length; } catch (e) { storageBlocked = e.name === 'SecurityError'; }
parent.postMessage({cookieReadable, storageBlocked}, ${JSON.stringify(host)});`;

createServer(async (req, res) => {
  try {
    const request = new Request(new URL(req.url, origin), {headers: req.headers, method: req.method});
    const response = await runtimeResponse(request, env, async pathname => {
      if (documentPaths.has(pathname)) return {type: 'text/html; charset=utf-8', body: page};
      if (pathname === scriptPath) return {type: 'text/javascript; charset=utf-8', body: probe};
      return null;
    });
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch { res.writeHead(500, {'Cache-Control':'no-store'}); res.end(); }
}).listen(port, '127.0.0.1', () => console.log(`Runtime listening on ${origin}`));

// Optional disposable parent on its own loopback address. The probe passes
// only when the browser executes the sandboxed script and sends a real message.
if (args.includes('--probe-host')) {
  const parent = new URL(host);
  if (parent.hostname !== '127.0.0.1' || new URL(origin).hostname === parent.hostname) throw Error('Use distinct loopback hosts for the cookie probe');
  createServer((_req, res) => {
    res.writeHead(200, {'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Set-Cookie':marker+'=1; Path=/s2-probe; SameSite=Lax'});
    res.end(`<!doctype html><title>Host isolation check</title><output>waiting</output>
<script>addEventListener('message',e=>{if(e.source!==document.querySelector('iframe').contentWindow||e.origin!=='null')return;
const ok=document.cookie.split('; ').includes('${marker}=1') && e.data.cookieReadable===false && e.data.storageBlocked===true;
document.querySelector('output').textContent=ok?'PASS: host cookie inaccessible; localStorage blocked':'FAIL';});</script>
<iframe sandbox="${sandbox}" src="${origin}/fixture.reader/1.0.0/"></iframe>`);
  }).listen(Number(parent.port),parent.hostname);
}
