// Dedicated local synthetic conversion. Never reads user documents or other DBs.
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const root=new URL('../',import.meta.url),origin='http://127.0.0.1:18148';
const inspected=spawnSync('docker',['inspect','ddlitab-2331-web'],{encoding:'utf8',windowsHide:true});
assert.equal(inspected.status,0);const web=JSON.parse(inspected.stdout)[0];
assert.equal(web.Config.Labels.project,'ddlitab-2331');assert.equal(web.State.Running,true);
assert.equal(web.NetworkSettings.Ports['18148/tcp'][0].HostIp,'127.0.0.1');
const accounts=JSON.parse(await readFile(new URL('runtime/local2331/accounts.json',root),'utf8'));
const fixture=await readFile(new URL('artifacts/itab-2.3.31/pdf-browser-fixture.pdf',root));
assert.ok(fixture.length<2000&&fixture.subarray(0,4).toString()==='%PDF');
const sessions=[];
async function login(name){
  const account=accounts.find(a=>a.username===name);assert.ok(account);
  const r=await fetch(origin+'/dtab/auth/login',{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{Origin:origin,'X-Dtab-Client':'newtab-v1','Content-Type':'application/json'},body:JSON.stringify(account)});
  assert.equal(r.status,200);const {data}=await r.json();
  const headers={Origin:origin,'X-Dtab-Client':'newtab-v1',Cookie:r.headers.get('set-cookie').split(';')[0],'X-Dtab-CSRF':data.csrfToken};
  sessions.push(headers);return headers;
}
function call(headers,route,method='GET',body){
  assert.ok(route.startsWith('/dtab/'));
  return fetch(origin+route,{method,redirect:'error',signal:AbortSignal.timeout(30000),headers:{...headers,...(body!==undefined&&!(body instanceof FormData)?{'Content-Type':'application/json'}:{})},...(body===undefined?{}:{body:body instanceof FormData?body:JSON.stringify(body)})});
}
const report={timestamp:new Date().toISOString(),origin,browserDownload:false,syntheticInput:true};
try{
  const admin=await login('localadmin'),friend=await login('localfriend');
  const status=await call(admin,'/dtab/components/status');assert.equal(status.status,200);
  const capabilities=(await status.json()).data;assert.equal(capabilities.billingEnabled,false);assert.ok(capabilities.operations.includes('pdf-to-word'));
  const form=new FormData();form.append('file',new Blob([fixture],{type:'application/pdf'}),'pdf-browser-fixture.pdf');form.append('type','word');form.append('pageRange','0-0');form.append('layout','1');
  const submit=await call(admin,'/dtab/components/pdf/pdfConversion','POST',form);assert.equal(submit.status,200);
  const task=(await submit.json()).data;assert.equal(typeof task,'string');
  assert.equal((await call(friend,'/dtab/components/pdf/getCovertStatus?taskId='+encodeURIComponent(task))).status,404);
  let record;const deadline=Date.now()+65000;
  while(Date.now()<deadline){
    const r=await call(admin,'/dtab/components/pdf/getCovertStatus?taskId='+encodeURIComponent(task));assert.equal(r.status,200);
    const data=(await r.json()).data;if(data!==0){record=data;break;}await new Promise(r=>setTimeout(r,250));
  }
  assert.ok(record?.postConversionAddress?.startsWith('result:'));assert.ok(record.content.endsWith('.docx'));
  const req={fileUrl:record.postConversionAddress};
  assert.equal((await call(friend,'/dtab/components/downloadFile','POST',req)).status,404);
  const address=await call(admin,'/dtab/components/downloadFile','POST',req);assert.equal(address.status,200);
  const route=(await address.json()).data;assert.match(route,/^\/dtab\/components\/files\/[a-f0-9-]+$/);
  assert.equal((await call(friend,route)).status,404);
  assert.equal((await fetch(origin+route,{redirect:'error',signal:AbortSignal.timeout(15000)})).status,401);
  const download=await call(admin,route);assert.equal(download.status,200);const bytes=Buffer.from(await download.arrayBuffer());assert.ok(bytes.length>1000);
  // Inspect the actual returned DOCX zip without writing it into the container.
  const script="const fs=require('node:fs');const JSZip=require('/app/webos/ddli-lite/tools/pdf-engine/node_modules/jszip');(async()=>{const z=await JSZip.loadAsync(fs.readFileSync(0));const xml=await z.file('word/document.xml').async('string');if(!xml.includes('DDLI local PDF acceptance 2331'))process.exit(2);console.log('verified');})().catch(()=>process.exit(3));";
  const verified=spawnSync('docker',['exec','-i','ddlitab-2331-web','node','-e',script],{input:bytes,windowsHide:true,timeout:30000,maxBuffer:1024});assert.equal(verified.status,0,'Returned DOCX must contain the synthetic input text');
  const out=new URL('artifacts/itab-2.3.31/pdf-api-results/',root);await mkdir(out,{recursive:true});
  const filename='word-'+Date.now()+'.docx';await writeFile(new URL(filename,out),bytes,{flag:'wx'});
  Object.assign(report,{passed:true,textVerified:true,taskIsolation:true,fileIsolation:true,anonymousDenied:true,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),output:'artifacts/itab-2.3.31/pdf-api-results/'+filename,record});
}finally{
  for(const headers of sessions)assert.equal((await call(headers,'/dtab/auth/logout','POST',{})).status,200);
}
await writeFile(new URL('artifacts/itab-2.3.31/pdf-live.json',root),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({...report,record:undefined},null,2));
