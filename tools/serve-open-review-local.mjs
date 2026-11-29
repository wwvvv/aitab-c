// Local-only review identity is synthesized in-process; never expose the signer.
// The HTTPS JWKS listener is loopback-only (19445); only the HTTP UI is container-published.
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import {readFile,realpath} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createHash,generateKeyPairSync,randomBytes,sign,timingSafeEqual} from 'node:crypto';
import {createRequire} from 'node:module';
import open from '../source/workers/src/open.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const docker=process.argv[2]==='--docker-preview';
const local=path.join(root,docker?'runtime/local-preview':'runtime/s6-desktop-verify');
const tlsDir=path.join(local,'open-tls');
const dist=path.join(root,docker?'artifacts/local-preview-web/public/dashboard':'artifacts/open-review/dashboard');
const origin='http://open.localhost:19444',team='127.0.0.1:19445';
const email=process.env.AITAB_LOCAL_REVIEWER_EMAIL,password=process.env.AITAB_LOCAL_REVIEWER_PASSWORD;
if(!/^qa-review-[a-f0-9]+@example\.invalid$/.test(email||'')||!password||password.length<32)throw Error('Dedicated local reviewer required');
const pg=docker?new URL(JSON.parse(await readFile(path.join(local,'wrangler.local.jsonc'),'utf8')).hyperdrive[0].localConnectionString):new URL(process.env.AITAB_DRAFT_TEST_DATABASE_URL);
if(pg.protocol!=='postgresql:'||pg.hostname!==(docker?'postgres':'127.0.0.1')||pg.pathname!==(docker?'/aitab_local_preview':'/aitab_s6_draftcheck')||(docker&&!pg.password))throw Error('Dedicated local database required');
if(path.resolve(process.env.NODE_EXTRA_CA_CERTS??'')!==path.join(tlsDir,'cert.pem'))throw Error('Local certificate trust required');
const accounts=new Map([[email,createHash('sha256').update(password).digest()]]);
if(docker){
  const admin=process.env.AITAB_LOCAL_ADMIN_EMAIL, secret=process.env.AITAB_LOCAL_ADMIN_PASSWORD;
  if(!/^qa-admin-[a-f0-9]+@example\.invalid$/.test(admin||'')||!secret||secret.length<32)throw Error('Dedicated local administrator required');
  accounts.set(admin,createHash('sha256').update(secret).digest());
}
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const aud=randomBytes(32).toString('base64url'),kid=randomBytes(16).toString('hex');
const jwks=JSON.stringify({keys:[{...publicKey.export({format:'jwk'}),kid,alg:'RS256',use:'sig'}]});
const issuer=https.createServer({key:await readFile(path.join(tlsDir,'key.pem')),cert:await readFile(path.join(tlsDir,'cert.pem'))},(req,res)=>{
  if(req.method!=='GET'||req.url!=='/cdn-cgi/access/certs'){res.writeHead(404).end();return;}
  res.writeHead(200,{'Content-Type':'application/json'}).end(jwks);
});
await new Promise((ok,fail)=>issuer.once('error',fail).listen(19445,'127.0.0.1',ok));
const require=createRequire(new URL('../source/workers/package.json',import.meta.url));
const proxy=await require('wrangler').getPlatformProxy({configPath:path.join(local,'wrangler.local.jsonc'),persist:{path:path.join(local,'state/v3')},remoteBindings:false});
const mimes={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.ico':'image/x-icon'};
const env={...proxy.env,HYPERDRIVE_DIRECT:{connectionString:pg.href},APP_ORIGIN:'http://localhost:19442',APP_RUNTIME_DOMAIN:'http://127.0.0.1:19443',CORS_ADMIN_ORIGINS:[origin],ACCESS_TEAM_DOMAIN:team,ACCESS_AUD_TAG:aud,ASSETS:{async fetch(request){
  const pathname=decodeURIComponent(new URL(request.url).pathname);
  if(pathname.includes('\\')||pathname.includes('\0')||pathname.includes(':'))return new Response(null,{status:404});
  if(!pathname.startsWith('/dashboard/'))return new Response(null,{status:404});
  const file=path.resolve(dist,pathname==='/dashboard/'?'index.html':'.'+pathname.slice('/dashboard'.length));
  if(!file.startsWith(dist+path.sep))return new Response(null,{status:404});
  try{if(!(await realpath(file)).startsWith(await realpath(dist)+path.sep))return new Response(null,{status:404});return new Response(request.method==='HEAD'?null:await readFile(file),{headers:{'Content-Type':mimes[path.extname(file)]||'application/octet-stream'}});}catch{return new Response(null,{status:404});}
}}};
const sessions=new Map();
function assertion(email){const now=Math.floor(Date.now()/1000);const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url');const data=encode({alg:'RS256',kid})+'.'+encode({iss:'https://'+team,aud:[aud],sub:email,email,iat:now,nbf:now,exp:now+60});return data+'.'+sign('RSA-SHA256',Buffer.from(data),privateKey).toString('base64url');}
const server=http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  try{
    if(req.headers.host!==new URL(origin).host||!req.url.startsWith('/')||req.url.startsWith('//')){res.writeHead(403).end();return;}
    if(req.url==='/local-login'&&req.method==='GET'){
      res.writeHead(200,{'Content-Type':'text/html;charset=utf-8','Content-Security-Policy':"default-src 'none'; form-action 'self'; frame-ancestors 'none'"}).end('<!doctype html><html lang="zh-CN"><title>本地审核员登录</title><form method="post"><label>测试邮箱<input name="email" type="email" required></label><label>密码<input name="password" type="password" required></label><button>登录</button></form></html>');return;
    }
    const chunks=[];let size=0;for await(const ch of req){size+=ch.length;if(size>65536){res.writeHead(413).end();return;}chunks.push(ch);}const body=Buffer.concat(chunks);
    if(req.url==='/local-login'&&req.method==='POST'){
      const form=new URLSearchParams(body.toString());
      const identity=form.get('email'), digest=accounts.get(identity);
      if(req.headers.origin!==origin||!digest||!timingSafeEqual(digest,createHash('sha256').update(form.get('password')||'').digest())){res.writeHead(403).end();return;}
      for(const [id,s] of sessions)if(Date.now()>=s.expires)sessions.delete(id);
      const session=randomBytes(32).toString('base64url');sessions.set(session,{identity,expires:Date.now()+15*60000});
      res.writeHead(303,{'Set-Cookie':`open_qa=${session}; Path=/; HttpOnly; SameSite=Strict; Max-Age=900`,Location:'/dashboard/'}).end();return;
    }
    const headers=new Headers();for(const name of ['origin','content-type','sec-fetch-site','x-csrf-token'])if(typeof req.headers[name]==='string')headers.set(name,req.headers[name]);
    const cookie=req.headers.cookie?.split(';').map(item=>item.trim()).find(item=>item.startsWith('open_qa='));
    const session=sessions.get(cookie?.slice('open_qa='.length));
    if(session&&Date.now()<session.expires)headers.set('Cf-Access-Jwt-Assertion',assertion(session.identity));
    const result=await open.fetch(new Request(origin+req.url,{method:req.method,headers,...(body.length?{body}: {})}),env);
    res.writeHead(result.status,Object.fromEntries(result.headers));res.end(Buffer.from(await result.arrayBuffer()));
  }catch{res.writeHead(500).end();}
});
server.listen(19444,docker?'0.0.0.0':'127.0.0.1',()=>console.log('Local review login ready'));
