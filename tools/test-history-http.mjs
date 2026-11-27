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
const a=await login(accounts[0]),b=await login(accounts[1]);
async function initialize(call){
 for(const kind of ['desktop','apps']){
  const read=await call('/dtab/'+kind);assert.equal(read.status,200);
  if(read.body.data.revision===0)assert.equal((await call('/dtab/'+kind,'PUT',{expectedRevision:0,[kind]:read.body.data[kind]})).status,200);
 }
}
await initialize(a);await initialize(b);
const desktop=(await a('/dtab/desktop')).body.data;
const apps=(await a('/dtab/apps')).body.data;
const made=await a('/dtab/history/create','POST',{requestId:randomUUID(),label:'HTTP独立实例验收'});assert.equal(made.status,200);
const snapshotId=made.body.data.snapshotId;
assert.equal((await b('/dtab/history/preview','POST',{snapshotId})).status,404);
const changed=structuredClone(apps.apps);changed.todoFolder.push({id:'http-check',name:'HTTP test'});changed.todo.push({id:randomUUID(),content:'temporary history restore fixture',folderId:'http-check',done:false,ct:1,ut:1,color:'',expire:''});
assert.equal((await a('/dtab/apps','PUT',{expectedRevision:apps.revision,apps:changed})).status,200);
const preview=await a('/dtab/history/preview','POST',{snapshotId});assert.equal(preview.status,200);
assert.equal(preview.body.data.snapshot,undefined);
const request={requestId:randomUUID(),snapshotId,scopes:['todos'],expected:preview.body.data.expected};
const restored=await a('/dtab/history/restore','POST',request);assert.equal(restored.status,200);
assert.deepEqual((await a('/dtab/history/restore','POST',request)).body,restored.body);
assert.deepEqual((await a('/dtab/history/receipt','POST',{requestId:request.requestId})).body.data.result,restored.body.data);
assert.deepEqual((await a('/dtab/apps')).body.data.apps,apps.apps);
assert.deepEqual((await a('/dtab/desktop')).body.data,desktop);
const safety=await a('/dtab/history/preview','POST',{snapshotId:restored.body.data.backupSnapshotId});assert.equal(safety.status,200);assert.equal(safety.body.data.summary.todos,changed.todo.length);
assert.deepEqual((await b('/dtab/history/list','POST',{})).body.data.snapshots,[]);
const list=await a('/dtab/history/list','POST',{});assert.ok(list.body.data.snapshots.length<=5);
const rootResponse=await fetch(origin+'/');assert.equal(rootResponse.status,200);
for(const file of ['history-ui.mjs','history-controller.mjs'])assert.equal((await fetch(origin+'/ddli.cn/'+file)).status,200);
await a('/dtab/auth/logout','POST',{});await b('/dtab/auth/logout','POST',{});
const report={timestamp:new Date().toISOString(),origin,database:instance.database,passed:true,actualHttp:true,browserVerified:false,checks:['login and document initialization','current history creation and private preview','todos-only restore and safety point','duplicate restore and receipt','desktop unchanged and other account isolated','original entry and history modules served'],businessDataUntouched:true};
await writeFile(new URL('artifacts/itab-2.3.31/history-http.json',root),JSON.stringify(report,null,2));console.log(report);
