// Two independent cookie sessions/device IDs against the actual Docker HTTP
// server. This is a protocol test, not proof of two browser profiles.
import assert from 'node:assert/strict';import {readFile,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
const root=new URL('../',import.meta.url),origin='http://127.0.0.1:18148';
const accounts=JSON.parse(await readFile(new URL('runtime/local2331/accounts.json',root),'utf8'));
const account=accounts.find(a=>a.username==='localadmin');assert.ok(account);
const clients=[];
async function login(){
 const response=await fetch(origin+'/dtab/auth/login',{method:'POST',headers:{Origin:origin,'X-Dtab-Client':'newtab-v1','Content-Type':'application/json'},body:JSON.stringify(account)});assert.equal(response.status,200);
 const {data}=await response.json();const headers={Origin:origin,'X-Dtab-Client':'newtab-v1','Content-Type':'application/json',Cookie:response.headers.get('set-cookie').split(';')[0],'X-Dtab-CSRF':data.csrfToken};
 const client={deviceId:'acceptance-'+randomUUID(),headers,async post(path,body){const response=await fetch(origin+path,{method:'POST',headers,body:JSON.stringify(body)});assert.equal(response.status,200);return (await response.json()).data;}};
 clients.push(client);return client;
}
try{
 const a=await login(),b=await login();assert.notEqual(a.headers.Cookie,b.headers.Cookie);assert.notEqual(a.deviceId,b.deviceId);
 const id=randomUUID(),title='V2 双设备冲突验收',now=Date.now();
 const add={action:'add',id,title,content:'专用协议验收便签，不含个人资料。',fixed:false,ct:now,version:0,clientSeq:1,conflictOf:null};
 const push=(client,notes)=>client.post('/dtab/notes/push',{deviceId:client.deviceId,notes});
 const created=await push(a,[add]);assert.equal(created.results[0].status,'ok');
 const bRead=await b.post('/dtab/notes/sync',{since:0});assert.equal(bRead.updates.find(n=>n.id===id).version,1);
 const update=(content,clientSeq)=>({action:'update',id,title,content,fixed:false,version:1,clientSeq,conflictOf:null});
 const editA=update('设备 A 的修改：两份内容都必须保留。',2),editB=update('设备 B 的修改：两份内容都必须保留。',1);
 const results=await Promise.all([push(a,[editA]),push(b,[editB])]);
 assert.deepEqual(results.map(r=>r.results[0].status).sort(),['conflict','ok']);
 const conflict=results.find(r=>r.results[0].status==='conflict').results[0];
 const beforeRetry=await b.post('/dtab/notes/sync',{since:bRead.serverTime});
 const rows=beforeRetry.updates.filter(n=>n.id===id||n.conflictOf===id);
 assert.equal(rows.length,2);assert.deepEqual(rows.map(n=>n.content).sort(),[editA.content,editB.content].sort());
 assert.deepEqual(await Promise.all([push(a,[editA]),push(b,[editB])]),results);
 const afterRetry=await a.post('/dtab/notes/sync',{since:beforeRetry.serverTime});
 assert.equal(afterRetry.serverTime,beforeRetry.serverTime);assert.deepEqual(afterRetry.updates,[]);assert.deepEqual(afterRetry.deletes,[]);
 const state={id,replicaId:conflict.replica.id,title,createdAt:new Date().toISOString()};
 await writeFile(new URL('runtime/local2331/v2-device-probe.json',root),JSON.stringify(state,null,2),{mode:0o600});
 const report={...state,origin,independentCookieSessions:true,distinctDeviceIds:true,realHTTP:true,
  initialNoteReadBySecondDevice:true,concurrentContentsPreserved:true,retriesReturnSameResults:true,retriesDoNotAdvanceCursor:true,
  cursor:afterRetry.serverTime,twoBrowserProfilesVerified:false,notesRetainedForUI:true};
 await writeFile(new URL('artifacts/itab-2.3.31/notes-v2-live-devices.json',root),JSON.stringify(report,null,2));console.log(report);
}finally{for(const client of clients)await fetch(origin+'/dtab/auth/logout',{method:'POST',headers:client.headers});}
