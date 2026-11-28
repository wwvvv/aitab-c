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
  const external=${JSON.stringify(host+'/csp-check')},results={},directives=[];
  document.addEventListener('securitypolicyviolation',e=>directives.push(e.effectiveDirective));
  async function rejected(fn){try{await fn();return false;}catch{return true;}}
  function xhr(url){return new Promise((resolve,reject)=>{const x=new XMLHttpRequest();x.onerror=reject;x.onload=resolve;x.open('GET',url);x.send();});}
  function connection(open){return new Promise((resolve,reject)=>{const x=open();x.onerror=()=>{x.close();reject();};x.onopen=()=>{x.close();resolve();};});}
  function resource(tag,url){return new Promise(resolve=>{const el=document.createElement(tag);el.onload=()=>resolve(true);el.onerror=()=>resolve(false);if(tag==='link'){el.rel='stylesheet';el.href=url;}else el.src=url;document.head.append(el);});}
  results.fetch=await rejected(()=>fetch(external));results.xhr=await rejected(()=>xhr(external));
  results.packageFetch=await rejected(()=>fetch('fixture.js'));results.packageXhr=await rejected(()=>xhr('fixture.js'));
  results.websocket=await rejected(()=>connection(()=>new WebSocket(external.replace(/^http:/,'ws:'))));
  results.eventsource=await rejected(()=>connection(()=>new EventSource(external)));
  results.img=!(await resource('img',external));results.script=!(await resource('script',external));
  results.font=await rejected(()=>new FontFace('probe','url('+external+')').load());
  results.packageImg=await resource('img','ok.svg');results.packageStyle=await resource('link','ok.css');
  const button=document.querySelector('button');
  results.popupBlocked=await new Promise(resolve=>{button.onclick=()=>resolve(navigator.userActivation.isActive&&window.open(external,'_blank')===null);button.disabled=false;});
  results.sdkHasNoOpen=![...Object.values(window.aitab),window.aitab].some(value=>value&&typeof value==='object'&&Object.keys(value).some(key=>/^(openUrl|openExternal|openLink)$/i.test(key)));
  results.csp=['connect-src','img-src','font-src'].every(d=>directives.includes(d))&&directives.some(d=>d.startsWith('script-src'));
  parent.postMessage({receipt:true,handshake:opts.errMsg,isolated,results},${JSON.stringify(host)});
});`;
const assets={
  '/fixture.app/1.0.0/':{entry:true,type:'text/html',body:'<html><head></head><body><button id="open-link" disabled>打开链接</button><script src="fixture.js"></script></body></html>'},
  '/fixture.app/1.0.0/fixture.js':{type:'application/javascript',body:app},
  '/fixture.app/1.0.0/ok.svg':{type:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'},
  '/fixture.app/1.0.0/ok.css':{type:'text/css',body:':root{color:inherit}'},
};
const code=await build({stdin:{contents:`import {injectPackageSdk,runtimeResponse} from './response.mjs';import {sdkScript} from './sdk.mjs';const assets=${JSON.stringify(assets)};export default {fetch(r){return runtimeResponse(r,{APP_ORIGIN:${JSON.stringify(host)},APP_RUNTIME_DOMAIN:${JSON.stringify(runtime)}},async path=>{if(r.headers.has('cookie'))return null;if(path==='/__aitab/sdk.v1.js')return {body:sdkScript(${JSON.stringify(host)}),type:'application/javascript'};return Object.hasOwn(assets,path)?injectPackageSdk(assets[path]):null;});}}`,resolveDir:fileURLToPath(new URL('../source/workers/src/runtime/',import.meta.url))},bundle:true,write:false,format:'esm',platform:'browser'});
const mf=new Miniflare(convertV4MiniflareOptions({workers:[{name:'browser-test',modules:true,script:code.outputFiles[0].text,compatibilityDate:'2026-11-13'}],host:'127.0.0.1',port:runtimePort}));await mf.ready;
const html=`<!doctype html><meta charset="utf-8"><title>公开运行验收</title><output>running</output><iframe sandbox="allow-scripts" referrerpolicy="no-referrer"></iframe><script>const f=document.querySelector('iframe');window.onmessage=e=>{if(e.source!==f.contentWindow||e.origin!=='null')return;if(e.data?.method==='aitab.hello')f.contentWindow.postMessage({aitab:1,method:'aitab.init',args:{sdkVersion:1,appId:'fixture.app',version:'1.0.0',launchOptions:{miniToolEnv:{buildVersion:1,windowInfo:{}}},frameToken:crypto.randomUUID()}},'*');if(e.data?.receipt){const ok=e.data.handshake==='getLaunchOptions:ok'&&e.data.isolated&&Object.values(e.data.results).every(Boolean);document.querySelector('output').textContent=ok?'PASS: opaque iframe, storage isolation, bundled SDK handshake and blocked external requests':'FAIL: '+JSON.stringify(e.data);}};f.src='${runtime}/fixture.app/1.0.0/';</script>`;
let unexpectedRequests=0;
const server=http.createServer((q,s)=>{
  if(q.url==='/csp-check'){unexpectedRequests++;s.writeHead(200).end();return;}
  if(q.url==='/receipt'){s.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({unexpectedRequests}));return;}
  s.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Set-Cookie':'host_fixture=local; Path=/; HttpOnly; SameSite=Lax','Referrer-Policy':'strict-origin-when-cross-origin'}).end(html);
});server.on('upgrade',(_,socket)=>{unexpectedRequests++;socket.destroy();});
server.listen(hostPort,'localhost',()=>console.log(host+'/ready'));
