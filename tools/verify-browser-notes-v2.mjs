// Verify changes made through the supplied iTab UI; no note mutations here.
import assert from 'node:assert/strict';import {readFile,writeFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url),origin='http://127.0.0.1:18148';
const accounts=JSON.parse(await readFile(new URL('runtime/local2331/accounts.json',root),'utf8'));
const marker='V2 增量编辑验收：升级后新增这一行。',title='DDLI 2331 浏览器保存验收';
const report={timestamp:new Date().toISOString(),noteWrites:false};
const deletion=JSON.parse(await readFile(new URL('runtime/local2331/v2-device-probe.json',root),'utf8'));
for(const account of accounts){
 const response=await fetch(origin+'/dtab/auth/login',{method:'POST',headers:{Origin:origin,'X-Dtab-Client':'newtab-v1','Content-Type':'application/json'},body:JSON.stringify(account)});assert.equal(response.status,200);
 const {data}=await response.json(),headers={Origin:origin,'X-Dtab-Client':'newtab-v1','Content-Type':'application/json',Cookie:response.headers.get('set-cookie').split(';')[0],'X-Dtab-CSRF':data.csrfToken};
 try{
  const r=await fetch(origin+'/dtab/apps',{headers});assert.equal(r.status,200);const apps=(await r.json()).data;
  const s=await fetch(origin+'/dtab/notes/sync',{method:'POST',headers,body:'{"since":0}'});assert.equal(s.status,200);const notes=(await s.json()).data;
  const note=notes.updates.find(n=>n.title===title);
  if(account.username==='localadmin'){
   assert.equal(apps.notesV2,true);assert.ok(note);assert.ok(note.content.includes(marker));assert.ok(note.version>=2);
   const old=apps.apps.notes.find(n=>n.id===note.id);assert.ok(old);assert.ok(!old.content.includes(marker));
   assert.ok(old.content.includes('本项目专用测试便签'));assert.ok(note.content.includes('本项目专用测试便签'));
   report.admin={migrated:true,originalContentPreserved:true,legacySnapshotNotOverwritten:true,incrementalEditPersisted:true,id:note.id,version:note.version,cursor:notes.serverTime};
   assert.ok(!notes.updates.some(n=>n.id===deletion.id));
   const tombstone=notes.deletes.find(n=>n.id===deletion.id);assert.ok(tombstone);assert.ok(tombstone.version>=3);
   const replica=notes.updates.find(n=>n.id===deletion.replicaId);assert.ok(replica);assert.ok(replica.content.includes('设备 B'));
   report.admin.authorizedMainDeletionSynced=true;report.admin.tombstoneVersion=tombstone.version;report.admin.conflictReplicaRetained=true;
  }else{assert.equal(note,undefined);assert.ok(!JSON.stringify(notes).includes(marker));report.friend={adminNoteAbsent:true,enabled:apps.notesV2};}
 }finally{assert.equal((await fetch(origin+'/dtab/auth/logout',{method:'POST',headers})).status,200);}
}
await writeFile(new URL('artifacts/itab-2.3.31/browser-notes-v2.json',root),JSON.stringify(report,null,2));console.log(report);
