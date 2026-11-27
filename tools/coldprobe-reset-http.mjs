// Isolated-fixture HTTP reset checks. Never invoked in the 18149 container.
// The input cookie is for the synthetic administrator in the fresh database.
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';

let step='input';
try{
 let raw='';for await(const part of process.stdin)raw+=part;
 const input=JSON.parse(raw),origin='http://127.0.0.1:18149',admin={cookie:input.cookie,csrf:input.csrf};
 assert.ok(admin.cookie&&admin.csrf);
 async function request(path,{method='GET',body,session=admin,expected=200,csrf=true}={}){
  const response=await fetch(origin+path,{method,redirect:'error',signal:AbortSignal.timeout(15000),
   headers:{origin,'x-dtab-client':'newtab-v1',...(session?{cookie:session.cookie,...(csrf?{'x-dtab-csrf':session.csrf}:{})}:{}),
    ...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  assert.equal(response.status,expected,'unexpected HTTP status for '+path);
  const value=await response.json();return {data:value.data,response};
 }
 async function login(account){
  const result=await request('/dtab/auth/login',{method:'POST',body:account,session:null});
  const cookie=result.response.headers.getSetCookie().find(value=>value.startsWith('ddlihistory2331_session='))?.split(';')[0];
  assert.ok(cookie&&result.data.csrfToken);return {cookie,csrf:result.data.csrfToken};
 }
 const desktop=async session=>(await request('/dtab/desktop',{session})).data;
 const reset=async(body,options={})=>(await request('/dtab/desktop/reset',{method:'POST',body,...options})).data;
 step='second-fixture-account';
 const other={username:'coldreset_other',password:randomBytes(24).toString('base64url')};
 await request('/dtab/admin/users',{method:'POST',body:other});
 const otherSession=await login(other),otherInitial=await desktop(otherSession);
 assert.equal(otherInitial.revision,0);
 const otherDocument=structuredClone(otherInitial.desktop);otherDocument.baseConfig.ddliResetFixture='other-account';
 await request('/dtab/desktop',{method:'PUT',session:otherSession,body:{expectedRevision:0,desktop:otherDocument}});
 const otherBefore=await desktop(otherSession);
 step='record-current-data';
 const before=await desktop(admin),template=(await request('/catalog/desktop-template',{session:null})).data;
 assert.equal(before.initialized,true);assert.equal(typeof template.version,'string');assert.match(template.contentHash,/^[a-f0-9]{64}$/);
 const appsBefore=(await request('/dtab/apps')).data;
 const notesBefore=(await request('/dtab/notes/sync',{method:'POST',body:{since:0}})).data;
 const historyBefore=(await request('/dtab/history/list',{method:'POST',body:{}})).data;
 assert.ok(appsBefore.apps.todo.some(item=>item.content==='独立容器待办测试'));
 assert.ok(notesBefore.updates.some(item=>item.content==='这是一条全新隔离数据库中的测试便签。'));
 assert.ok(historyBefore.snapshots.length>=1);
 await request('/dtab/history/preview',{method:'POST',session:otherSession,
  body:{snapshotId:historyBefore.snapshots[0].snapshotId},expected:404});
 step='personalize-desktop';
 const personal=structuredClone(before.desktop);personal.baseConfig.ddliResetFixture='personal-before-reset';
 personal.navConfig.push({id:'coldreset-group',name:'独立重置样例',children:[]});
 await request('/dtab/desktop',{method:'PUT',body:{expectedRevision:before.revision,desktop:personal}});
 const changed=await desktop(admin);assert.equal(changed.revision,before.revision+1);
 const selection={kind:'icon',expectedRevision:changed.revision,templateVersion:template.version,
  templateContentHash:template.contentHash,requestId:randomUUID()};
 step='reset-requires-csrf';
 await reset(selection,{csrf:false,expected:403});assert.deepEqual(await desktop(admin),changed);
 step='commit-icon-reset';
 const first=await reset(selection);assert.equal(first.revision,changed.revision+1);assert.equal(first.reset.replayed,false);
 assert.deepEqual(first.desktop.navConfig,template.navConfig);assert.deepEqual(first.desktop.unionConfig,template.unionConfig);
 assert.deepEqual(first.desktop.baseConfig,personal.baseConfig);
 const afterIcon=await desktop(admin);assert.equal(afterIcon.revision,first.revision);assert.deepEqual(afterIcon.desktop,first.desktop);
 step='idempotent-retry-and-conflict';
 const retry=await reset(selection);assert.equal(retry.reset.replayed,true);assert.equal(retry.reset.superseded,false);
 assert.equal(retry.revision,first.revision);assert.deepEqual(retry.desktop,first.desktop);
 await reset({...selection,requestId:randomUUID()},{expected:409});
 const invalidHash=template.contentHash==='0'.repeat(64)?'1'.repeat(64):'0'.repeat(64);
 await reset({...selection,expectedRevision:first.revision,templateContentHash:invalidHash,requestId:randomUUID()},{expected:409});
 assert.deepEqual(await desktop(admin),afterIcon);
 step='later-edit-and-replayed-reset';
 const later=structuredClone(afterIcon.desktop);later.baseConfig.ddliResetFixture='later-edit-must-stay';
 await request('/dtab/desktop',{method:'PUT',body:{expectedRevision:afterIcon.revision,desktop:later}});
 const afterLater=await desktop(admin),superseded=await reset(selection);
 assert.equal(superseded.reset.replayed,true);assert.equal(superseded.reset.superseded,true);
 assert.equal(superseded.revision,afterLater.revision);assert.deepEqual(superseded.desktop,afterLater.desktop);
 assert.equal(superseded.desktop.baseConfig.ddliResetFixture,'later-edit-must-stay');
 step='commit-base-reset';
 const baseIntent={kind:'base',expectedRevision:afterLater.revision,templateVersion:template.version,
  templateContentHash:template.contentHash,requestId:randomUUID()};
 const base=await reset(baseIntent);assert.equal(base.revision,afterLater.revision+1);
 assert.deepEqual(base.desktop.baseConfig,template.baseConfig);assert.deepEqual(base.desktop.navConfig,template.navConfig);
 assert.deepEqual(base.desktop.unionConfig,template.unionConfig);
 const finalDesktop=await desktop(admin);assert.equal(finalDesktop.revision,base.revision);assert.deepEqual(finalDesktop.desktop,base.desktop);
 step='unrelated-data-unchanged';
 assert.deepEqual((await request('/dtab/apps')).data,appsBefore);
 assert.deepEqual((await request('/dtab/notes/sync',{method:'POST',body:{since:0}})).data,notesBefore);
 assert.deepEqual((await request('/dtab/history/list',{method:'POST',body:{}})).data,historyBefore);
 assert.deepEqual(await desktop(otherSession),otherBefore);
 process.stdout.write(JSON.stringify({passed:true,iconResetCommitted:true,baseResetCommitted:true,
  csrfRequired:true,staleRevisionRejected:true,badTemplateHashRejected:true,retryIdempotent:true,
  laterEditSurvivedRetry:true,appsTodoUnchanged:true,v2NotesUnchanged:true,historyUnchanged:true,
  otherAccountUnchanged:true,otherAccountHistoryDenied:true,onlySyntheticAccountsAndDatabase:true,
  actual18149ResetPerformed:false,browserAcceptance:false}));
}catch{
 process.stderr.write('COLDPROBE_HTTP_FAILED:'+step+'\n');process.exitCode=1;
}
