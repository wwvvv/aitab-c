import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
const root=new URL('../',import.meta.url),state=new URL('runtime/history2331/',root);
const instance=JSON.parse(await readFile(new URL('instance.json',state),'utf8'));
assert.equal(instance.origin,'http://127.0.0.1:18149');assert.match(instance.database,/^ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$/);
const accounts=JSON.parse(await readFile(new URL('accounts.json',state),'utf8')),origin=instance.origin;
async function login(account){
 const response=await fetch(origin+'/dtab/auth/login',{method:'POST',headers:{origin,'content-type':'application/json','x-dtab-client':'newtab-v1'},body:JSON.stringify(account),redirect:'error'});
 assert.equal(response.status,200);const data=(await response.json()).data;
 const cookie=response.headers.getSetCookie().find(c=>c.startsWith(instance.cookieName+'=')).split(';')[0];
 return async(path,method='GET',body)=>{
  const headers={origin,cookie,'x-dtab-client':'newtab-v1','x-dtab-csrf':data.csrfToken};if(!(body instanceof FormData))headers['content-type']='application/json';
  const response=await fetch(origin+path,{method,headers,...(body===undefined?{}:{body:body instanceof FormData?body:JSON.stringify(body)}),redirect:'error'});
  return {status:response.status,body:await response.json()};
 };
}
const a=await login(accounts[0]),b=await login(accounts[1]);let task;
try{
 const status=await a('/dtab/components/status');assert.equal(status.status,200);assert.ok(status.body.data.operations.includes('image-ocr'));
 const form=new FormData();form.set('file',new Blob([await readFile(new URL('artifacts/itab-2.3.31/ocr-probe.png',root))],{type:'image/png'}),'ocr-fixture.png');
 const made=await a('/dtab/components/pdf/ocrImage','POST',form);assert.equal(made.status,200);task=made.body.data;
 assert.equal((await b('/dtab/components/pdf/getCovertStatus?taskId='+task)).status,404);
 let result;const deadline=Date.now()+65000;
 while(Date.now()<deadline){const r=await a('/dtab/components/pdf/getCovertStatus?taskId='+task);assert.equal(r.status,200);if(r.body.data!==0){result=r.body.data;break;}await new Promise(resolve=>setTimeout(resolve,200));}
 assert.ok(result);assert.equal(result.type,2);assert.match(result.content,/DDLI\s+OCR\s+2331/);assert.ok(result.content.replace(/\s/g,'').includes('历史恢复测试'));
 assert.equal((await b('/dtab/components/downloadFile','POST',{fileUrl:result.postConversionAddress})).status,404);
 const rows=(await a('/dtab/components/records/getPage','POST',{})).body.data.data;assert.equal(rows.find(r=>r.id===task).content,'');
 assert.ok(!(await b('/dtab/components/records/getPage','POST',{})).body.data.data.some(r=>r.id===task));
 const report={timestamp:new Date().toISOString(),origin,passed:true,actualHttp:true,actualEngine:true,syntheticImageOnly:true,text:result.content,checks:['advertised ready models','multipart upload','pending/completed polling','original OCR record type and text','other account 404','metadata-only history'],browserVerified:false};
 await writeFile(new URL('artifacts/itab-2.3.31/ocr-http.json',root),JSON.stringify(report,null,2));console.log(report);
}finally{if(task)await a('/dtab/components/records/delete','DELETE',{id:task});await a('/dtab/auth/logout','POST',{});await b('/dtab/auth/logout','POST',{});}
