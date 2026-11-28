// Transport probe only: authorization and revocation belong to the real PG/R2 test.
// Two TLS hosts, a disposable browser profile, no browser sandbox or cookie-policy bypass.
import https from 'node:https';
import {spawn,execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {X509Certificate,createHash,randomBytes} from 'node:crypto';
const bins=process.argv.slice(2);if(!bins.length)throw Error('Pass an installed Chromium browser executable');
const pem=execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=app.aitab.test','-addext','subjectAltName=DNS:app.aitab.test,DNS:web.aitab.test','-keyout','-','-out','-'],{encoding:'utf8',stdio:['ignore','pipe','ignore']});
const cert=pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/)[0],key=pem.replace(cert,'').trim();
const pin=createHash('sha256').update(new X509Certificate(cert).publicKey.export({format:'der',type:'spki'})).digest('base64');
const root=fileURLToPath(new URL('../runtime/browser-tests/',import.meta.url));mkdirSync(root,{recursive:true});
for(const bin of bins){
 const id=randomBytes(32).toString('base64url'),proof=randomBytes(32).toString('base64url'),path=`/run/${id}/fixture.app/1.0.0/`;
 let done;const result=new Promise(r=>{done=r});let pageCookie=false;const stages=[];
 const server=https.createServer({key,cert},(q,s)=>{
  const host=q.headers.host.split(':')[0],port=server.address().port;
  if(stages.length<12)stages.push({host,step:q.url==='/'?'root':q.url==='/run/bootstrap'?'bootstrap':q.url===path?'document':q.url===path+'pixel.png'?'image':'other',dest:q.headers['sec-fetch-dest'],origin:q.headers.origin});
  s.setHeader('Cache-Control','private, no-store');s.setHeader('Referrer-Policy','no-referrer');
  if(host==='web.aitab.test'&&q.url==='/'){
   s.setHeader('Referrer-Policy','strict-origin-when-cross-origin');
   s.setHeader('Content-Type','text/html');s.end(`<iframe name="f" sandbox="allow-scripts" referrerpolicy="no-referrer"></iframe><form method="post" action="https://app.aitab.test:${port}/run/bootstrap" target="f"></form><script>document.forms[0].submit()</script>`);return;
  }
  if(host!=='app.aitab.test'){s.writeHead(404).end();return;}
  if(q.url==='/run/bootstrap'&&q.method==='POST'&&q.headers.origin===`https://web.aitab.test:${port}`&&q.headers['sec-fetch-dest']==='iframe'){
   s.writeHead(303,{'Set-Cookie':`__Secure-aitab_run=${proof}; Path=${path}; Secure; HttpOnly; SameSite=None; Partitioned; Max-Age=120`,Location:path});s.end();return;
  }
  const hasProof=q.headers.cookie===`__Secure-aitab_run=${proof}`;
  if(q.url===path){pageCookie=hasProof;s.setHeader('Content-Security-Policy',`sandbox allow-scripts; default-src 'none'; img-src 'self'; frame-ancestors https://web.aitab.test:${port}`);s.setHeader('Content-Type','text/html');s.end('<img src="pixel.png">');return;}
  if(q.url===path+'pixel.png'){s.writeHead(hasProof?200:403).end();done({documentCookie:pageCookie,imageCookie:hasProof});return;}
  s.writeHead(404).end();
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;
 const proc=spawn(bin,['--headless=new','--disable-background-networking','--no-first-run','--no-default-browser-check','--no-proxy-server',`--user-data-dir=${mkdtempSync(root+'profile-')}`,`--ignore-certificate-errors-spki-list=${pin}`,'--host-resolver-rules=MAP web.aitab.test 127.0.0.1, MAP app.aitab.test 127.0.0.1, MAP * ~NOTFOUND',`https://web.aitab.test:${port}/`],{stdio:'ignore'});
 proc.once('error',()=>done({launchFailed:true}));const timer=setTimeout(()=>done({timedOut:true,stages}),30000);
 try {const receipt=await result; console.log(JSON.stringify({browser:bin.split(/[\\/]/).pop(),...receipt}));if(!receipt.documentCookie||!receipt.imageCookie)process.exitCode=1;}
 finally {clearTimeout(timer);proc.kill();server.closeAllConnections();server.close();}
}
