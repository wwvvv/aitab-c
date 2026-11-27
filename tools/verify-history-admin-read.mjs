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
  const response=await fetch(origin+path,{method,headers:{origin,cookie,'x-dtab-client':'newtab-v1','x-dtab-csrf':data.csrfToken,'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error'});
  return {status:response.status,body:await response.json()};
 };
}
const calls=[];
try{
 const a=await login(accounts[0]);calls.push(a);const b=await login(accounts[1]);calls.push(b);
 const paths=['/dtab/admin/users','/dtab/admin/settings'];const checks=[];
 for(const path of paths){
  const anonymous=await fetch(origin+path,{redirect:'error'});assert.equal(anonymous.status,401);
  const denied=await b(path);assert.equal(denied.status,403);
  const allowed=await a(path);assert.equal(allowed.status,200);
  if(path.endsWith('/users')){
   assert.ok(allowed.body.data.some(x=>x.username==='historyadmin'&&x.administrator));
   assert.ok(allowed.body.data.some(x=>x.username==='historyfriend'&&!x.administrator));
   for(const row of allowed.body.data)assert.deepEqual(Object.keys(row).sort(),['administrator','disabled','id','nickname','username']);
  }else{assert.equal(allowed.body.data.registration_open,false);assert.match(String(allowed.body.data.revision),/^[0-9]+$/);assert.ok(Number.isSafeInteger(Number(allowed.body.data.revision)));}
  checks.push({path,anonymous:401,ordinaryAccount:403,administrator:200});
 }
 const report={timestamp:new Date().toISOString(),origin,passed:true,actualHttp:true,checks,registrationRemainsClosed:true,noCredentialFieldsInUserList:true,adminWritesTested:false,onlySessionAndLoginBookkeepingChanged:true,browserInteractionTested:false};
 await writeFile(new URL('artifacts/itab-2.3.31/history-admin-read.json',root),JSON.stringify(report,null,2));console.log(report);
}finally{for(const call of calls)assert.equal((await call('/dtab/auth/logout','POST',{})).status,200);}
