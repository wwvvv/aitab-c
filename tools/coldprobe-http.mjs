// Executed inside the isolated probe web container. Secrets travel on stdin and
// stdout only to the supervising process, never to the evidence report.
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';

let step='input';
try {
  let raw=''; for await (const part of process.stdin) raw+=part;
  const input=JSON.parse(raw), origin='http://127.0.0.1:18149';
  assert.ok(['prepare','verify'].includes(input.phase));
  const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
  let cookie=input.cookie, csrf=input.csrf;
  async function request(path,method='GET',body){
    const response=await fetch(origin+path,{method,redirect:'error',signal:AbortSignal.timeout(12000),
      headers:{origin,'x-dtab-client':'newtab-v1',...(cookie?{cookie,'x-dtab-csrf':csrf}:{}),
        ...(body===undefined?{}:{'content-type':'application/json'})},
      ...(body===undefined?{}:{body:JSON.stringify(body)})});
    assert.equal(response.status,200,`unexpected HTTP status for ${path}`);
    const data=(await response.json()).data; assert.ok(data && typeof data==='object');
    return {response,data};
  }
  step='original-entry';
  const homepage=await fetch(origin+'/',{signal:AbortSignal.timeout(12000)});
  assert.equal(homepage.status,200);
  for(const path of ['/ddli.cn/history-ui.mjs','/ddli.cn/history-controller.mjs'])
    assert.equal((await fetch(origin+path,{signal:AbortSignal.timeout(12000)})).status,200);

  if(input.phase==='prepare'){
    step='login';
    const login=await request('/dtab/auth/login','POST',{username:input.username,password:input.password});
    cookie=login.response.headers.getSetCookie().find(x=>x.startsWith('ddlihistory2331_session='))?.split(';')[0];
    csrf=login.data.csrfToken; assert.ok(cookie && csrf);
    for(const kind of ['desktop','apps']){
      step='initialize-'+kind;
      const read=(await request('/dtab/'+kind)).data;
      if(read.revision===0)await request('/dtab/'+kind,'PUT',{expectedRevision:0,[kind]:read[kind]});
    }
    step='save-todo';
    const apps=(await request('/dtab/apps')).data;
    const changed=structuredClone(apps.apps), now=Date.now();
    const folderId='coldprobe-folder', todoId=randomUUID(), noteId=randomUUID();
    changed.todoFolder.push({id:folderId,name:'独立重启测试'});
    changed.todo.push({id:todoId,content:'独立容器待办测试',folderId,done:false,ct:now,ut:now,color:'',expire:''});
    await request('/dtab/apps','PUT',{expectedRevision:apps.revision,apps:changed});
    step='save-v2-note';
    const pushed=await request('/dtab/notes/push','POST',{deviceId:'isolated-coldprobe',notes:[{
      action:'add',id:noteId,title:'独立容器便签测试',content:'这是一条全新隔离数据库中的测试便签。',
      fixed:false,ct:now,version:0,clientSeq:1,conflictOf:null}]});
    assert.equal(pushed.data.results[0].status,'ok');
    step='save-history';
    const created=await request('/dtab/history/create','POST',{requestId:randomUUID(),label:'独立容器重启前'});
    const snapshotId=created.data.snapshotId; assert.ok(snapshotId);
    const preview=(await request('/dtab/history/preview','POST',{snapshotId})).data;
    assert.ok(preview.summary.notes>=1 && preview.summary.todos>=1);
    step='read-before';
    const desktop=(await request('/dtab/desktop')).data, finalApps=(await request('/dtab/apps')).data;
    const sync=(await request('/dtab/notes/sync','POST',{since:0})).data;
    const note=sync.updates.find(value=>value.id===noteId);
    assert.equal(note?.content,'这是一条全新隔离数据库中的测试便签。');
    assert.ok(finalApps.apps.todo.some(value=>value.id===todoId && value.content==='独立容器待办测试'));
    process.stdout.write(JSON.stringify({phase:'prepare',cookie,csrf,expected:{snapshotId,noteId,todoId,
      desktopHash:hash(desktop),appsHash:hash(finalApps),noteHash:hash(note),previewHash:hash(preview)}}));
  } else {
    step='session-after-restart';
    const session=(await request('/dtab/auth/session')).data;
    assert.equal(session.authenticated,true); assert.equal(session.user.username,'coldprobe_fixture');
    step='desktop-and-todo-after-restart';
    const desktop=(await request('/dtab/desktop')).data, apps=(await request('/dtab/apps')).data;
    assert.equal(hash(desktop),input.expected.desktopHash);assert.equal(hash(apps),input.expected.appsHash);
    assert.ok(apps.apps.todo.some(value=>value.id===input.expected.todoId && value.content==='独立容器待办测试'));
    step='note-after-restart';
    const sync=(await request('/dtab/notes/sync','POST',{since:0})).data;
    const note=sync.updates.find(value=>value.id===input.expected.noteId);
    assert.equal(hash(note),input.expected.noteHash);
    assert.equal(note.content,'这是一条全新隔离数据库中的测试便签。');
    step='history-after-restart';
    const preview=(await request('/dtab/history/preview','POST',{snapshotId:input.expected.snapshotId})).data;
    assert.equal(hash(preview),input.expected.previewHash);
    assert.ok(preview.summary.notes>=1 && preview.summary.todos>=1);
    process.stdout.write(JSON.stringify({phase:'verify',passed:true,originalEntry:true,sameSession:true,
      desktopUnchanged:true,todoPersisted:true,v2NotePersisted:true,historyPreviewUnchanged:true}));
  }
} catch {
  // Do not print the input, cookies, password or response body on a failure.
  process.stderr.write('COLDPROBE_HTTP_FAILED:'+step+'\n'); process.exitCode=1;
}
