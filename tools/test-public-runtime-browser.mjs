// Local-only transport acceptance: real workerd HTMLRewriter/SDK, two sites,
// a fixture application and a protocol peer (not the production desktop UI).
import http from 'node:http';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {mkdirSync} from 'node:fs';
const requireWorker=createRequire(new URL('../source/workers/package.json',import.meta.url));
const {Miniflare,convertV4MiniflareOptions}=createRequire(requireWorker.resolve('wrangler/package.json'))('miniflare');
const {build}=requireWorker('esbuild');const dir=fileURLToPath(new URL('../artifacts/s6-test-cache/',import.meta.url));mkdirSync(dir,{recursive:true});process.chdir(dir);
const hostPort=Number(process.argv[2]??19432),runtimePort=hostPort+1;
if(!Number.isInteger(hostPort)||hostPort<1024||runtimePort>65535)throw Error('Expected a pair of loopback ports');
const host=`http://localhost:${hostPort}`,runtime=`http://127.0.0.1:${runtimePort}`;
const app=`window.aitab.ready.then(async()=>{
  const opts=await window.aitab.miniTool.getLaunchOptions();
  function blocked(read){try{read();return false;}catch(error){return error.name==='SecurityError';}}
  let cookie;try{cookie=document.cookie;}catch(error){cookie=error.name==='SecurityError'?'':'unexpected error';}
  const isolated=cookie===''&&blocked(()=>localStorage.length)&&blocked(()=>indexedDB.open('fixture'));
  parent.postMessage({receipt:true,handshake:opts.errMsg,isolated},${JSON.stringify(host)});
});`;
const code=await build({stdin:{contents:`import {injectPackageSdk,runtimeResponse} from './response.mjs';import {sdkScript} from './sdk.mjs';export default {fetch(r){return runtimeResponse(r,{APP_ORIGIN:${JSON.stringify(host)},APP_RUNTIME_DOMAIN:${JSON.stringify(runtime)}},async path=>{if(r.headers.has('cookie'))return null;if(path==='/fixture.app/1.0.0/')return injectPackageSdk({entry:true,type:'text/html',body:'<html><head></head><body><script src="fixture.js"></script></body></html>'});if(path==='/__aitab/sdk.v1.js')return {body:sdkScript(${JSON.stringify(host)}),type:'application/javascript'};if(path==='/fixture.app/1.0.0/fixture.js')return {body:${JSON.stringify(app)},type:'application/javascript'};return null;});}}`,resolveDir:fileURLToPath(new URL('../source/workers/src/runtime/',import.meta.url))},bundle:true,write:false,format:'esm',platform:'browser'});
const mf=new Miniflare(convertV4MiniflareOptions({workers:[{name:'browser-test',modules:true,script:code.outputFiles[0].text,compatibilityDate:'2026-11-13'}],host:'127.0.0.1',port:runtimePort}));await mf.ready;
const html=`<!doctype html><meta charset="utf-8"><title>公开运行验收</title><output>running</output><iframe sandbox="allow-scripts" referrerpolicy="no-referrer"></iframe><script>const f=document.querySelector('iframe');window.onmessage=e=>{if(e.source!==f.contentWindow||e.origin!=='null')return;if(e.data?.method==='aitab.hello')f.contentWindow.postMessage({aitab:1,method:'aitab.init',args:{sdkVersion:1,appId:'fixture.app',version:'1.0.0',launchOptions:{miniToolEnv:{buildVersion:1,windowInfo:{}}},frameToken:crypto.randomUUID()}},'*');if(e.data?.receipt)document.querySelector('output').textContent=e.data.handshake==='getLaunchOptions:ok'&&e.data.isolated?'PASS: opaque iframe, host-only Cookie isolated, localStorage and IndexedDB denied, bundled SDK handshake and package script':'FAIL';};f.src='${runtime}/fixture.app/1.0.0/';</script>`;
const server=http.createServer((q,s)=>s.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Set-Cookie':'host_fixture=local; Path=/; HttpOnly; SameSite=Lax','Referrer-Policy':'strict-origin-when-cross-origin'}).end(html));server.listen(hostPort,'localhost',()=>console.log(host+'/ready'));
