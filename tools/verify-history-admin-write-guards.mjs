// Tests rejected settings writes only. Never enables registration or disables users.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url),state=new URL('runtime/history2331/',root);
const instance=JSON.parse(await readFile(new URL('instance.json',state),'utf8'));
assert.equal(instance.origin,'http://127.0.0.1:18149');assert.match(instance.database,/^ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$/);
const accounts=JSON.parse(await readFile(new URL('accounts.json',state),'utf8')),origin=instance.origin;
const sessions=[];
async function request(path,{session,method='GET',body,headers:overrides={}}={}){
 const headers=new Headers({origin,'x-dtab-client':'newtab-v1',...(session?{cookie:session.cookie,'x-dtab-csrf':session.csrf}:{}),...(body?{'content-type':'application/json'}:{})});
 for(const [key,value] of Object.entries(overrides))value===null?headers.delete(key):headers.set(key,value);
 const response=await fetch(origin+path,{method,headers,...(body?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(10000)});
 return {status:response.status,data:await response.json(),cookies:response.headers.getSetCookie()};
}
async function login(username){
 const account=accounts.find(a=>a.username===username);assert.ok(account);
 const response=await request('/dtab/auth/login',{method:'POST',body:account});assert.equal(response.status,200);
 const cookie=response.cookies.find(c=>c.startsWith(instance.cookieName+'='))?.split(';')[0];assert.ok(cookie);
 const session={cookie,csrf:response.data.data.csrfToken};sessions.push(session);return session;
}
try{
 const admin=await login('historyadmin'),ordinary=await login('historyfriend');
 const before=await request('/dtab/admin/settings',{session:admin});assert.equal(before.status,200);
 assert.equal(before.data.data.registration_open,false);assert.equal(before.data.data.default_desktop,null);
 const revision=Number(before.data.data.revision);assert.ok(Number.isSafeInteger(revision));
 const body={expectedRevision:revision,registrationOpen:false};
 const cases=[
  {name:'anonymous',expected:401},
  {name:'ordinary-account-valid-csrf',session:ordinary,expected:403},
  {name:'administrator-missing-csrf',session:admin,headers:{'x-dtab-csrf':null},expected:403},
  {name:'administrator-wrong-origin',session:admin,headers:{origin:'https://invalid.example'},expected:403},
  {name:'administrator-wrong-client',session:admin,headers:{'x-dtab-client':'invalid'},expected:403},
 ];
 const checks=[];
 for(const check of cases){
  const response=await request('/dtab/admin/settings',{session:check.session,method:'PUT',body,headers:check.headers});
  checks.push({name:check.name,status:response.status});assert.equal(response.status,check.expected,check.name);
 }
 const after=await request('/dtab/admin/settings',{session:admin});assert.equal(after.status,200);
 assert.deepEqual(after.data.data,before.data.data,'Rejected writes must not change settings or revision');
 const report={checkedAt:new Date().toISOString(),origin,actualHttp:true,checks,settingsAndRevisionUnchanged:true,registrationStayedClosed:true,defaultTemplateStayedNull:true,acceptedAdminSaveCoveredSeparately:'history-default-template-browser.json',onlyScriptSessionsAndLoginBookkeepingChanged:true,browserWritesTested:false,passed:true,scope:'Settings PUT permission/CSRF/origin/client rejection; no account disable, new credentials or registration-open test'};
 await writeFile(new URL('artifacts/itab-2.3.31/history-admin-write-guards.json',root),JSON.stringify(report,null,2)+'\n');console.log(report);
}finally{
 const results=await Promise.allSettled(sessions.map(session=>request('/dtab/auth/logout',{session,method:'POST',body:{}})));
 for(const result of results){assert.equal(result.status,'fulfilled','Script logout failed');assert.equal(result.value.status,200);}
}
