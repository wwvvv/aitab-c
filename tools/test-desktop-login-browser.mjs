// Local component harness, not a full desktop. No login modal, session result or
// ZIP renderer is simulated. Reuse the built desktop modules and a real guest API.
import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
const artifacts=fileURLToPath(new URL('../artifacts/',import.meta.url));
const root=path.resolve(artifacts,process.argv[3]||'workers/public');
if(!root.startsWith(path.resolve(artifacts)+path.sep))throw Error('Expected a built public directory under artifacts');
const upstream=new URL(process.env.AITAB_RUNTIME_TEST_ORIGIN||'http://localhost:19442');
if(upstream.protocol!=='http:'||!['localhost','127.0.0.1'].includes(upstream.hostname))throw Error('Loopback Worker required');
const html=`<!doctype html><meta charset="utf-8"><title>ZIP 登录门验收</title><script src="/ddli.cn/web-compat.js"></script><main id="app"></main><script type="module">
import {at as createApp,W as h,r as ref} from '/chunks/vendor-vue-Nq1w0RH7.js';
import Gate from '/ddli.cn/app-login-gate.mjs';import Frame from '/ddli.cn/restored-tool-frame.mjs';
const row={component:'publicZipApp',zipAppId:'example.counter',requiresLogin:true};
createApp({setup(){const opened=ref(false);return ()=>opened.value?h(Gate,{row,component:row.component,onCancel:()=>opened.value=false},{default:()=>h(Frame,{row,component:row.component})}):h('button',{id:'open',onClick:()=>opened.value=true},'打开 example.counter');}}).mount('#app');</script>`;
const types={'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
let anonymousStatus=null;
http.createServer(async(req,res)=>{
 try{
  const pathname=new URL(req.url,'http://localhost').pathname;
  if(req.method!=='GET'){res.writeHead(405).end();return;}
  if(pathname==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(html);return;}
  if(pathname==='/receipt'){res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({anonymousStatus}));return;}
  if(pathname==='/api/v1/auth/session'){
   const r=await fetch(new URL(pathname,upstream),{redirect:'error'});anonymousStatus=r.status;
   res.writeHead(r.status,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(Buffer.from(await r.arrayBuffer()));return;
  }
  const file=path.resolve(root,'.'+decodeURIComponent(pathname));
  if(!file.startsWith(root+path.sep))throw Error();
  const bytes=await readFile(file);res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'}).end(bytes);
 }catch{res.writeHead(404).end();}
}).listen(Number(process.argv[2]||19566),'127.0.0.1',function(){console.log(`http://127.0.0.1:${this.address().port}/`);});
