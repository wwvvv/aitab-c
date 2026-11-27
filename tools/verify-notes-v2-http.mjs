// Live Docker route check; does not push notes or opt an account into V2.
import assert from 'node:assert/strict';import {readFile,writeFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url),origin='http://127.0.0.1:18148';
const accounts=JSON.parse(await readFile(new URL('runtime/local2331/accounts.json',root),'utf8'));
const report={timestamp:new Date().toISOString(),origin,accounts:[],noteWrites:false};
for(const account of accounts){
 const login=await fetch(origin+'/dtab/auth/login',{method:'POST',headers:{Origin:origin,'X-Dtab-Client':'newtab-v1','Content-Type':'application/json'},body:JSON.stringify(account)});assert.equal(login.status,200);
 const {data}=await login.json(),headers={Origin:origin,'X-Dtab-Client':'newtab-v1','Content-Type':'application/json',Cookie:login.headers.get('set-cookie').split(';')[0],'X-Dtab-CSRF':data.csrfToken};
 try{
  const appsResponse=await fetch(origin+'/dtab/apps',{headers});assert.equal(appsResponse.status,200);
  const apps=(await appsResponse.json()).data;assert.equal(typeof apps.notesV2,'boolean');
  const probe=await fetch(origin+'/dtab/notes/sync',{method:'POST',headers,body:JSON.stringify({probe:true})});assert.equal(probe.status,200);
  const value=(await probe.json()).data;assert.equal(value.empty,!apps.notesV2);
  const sync=await fetch(origin+'/dtab/notes/sync',{method:'POST',headers,body:JSON.stringify({since:0})});assert.equal(sync.status,200);
  const snapshot=(await sync.json()).data;assert.ok(Number.isSafeInteger(snapshot.serverTime));assert.ok(Array.isArray(snapshot.updates)&&Array.isArray(snapshot.deletes));
  const denied=await fetch(origin+'/dtab/notes/push',{method:'POST',headers:{...headers,'X-Dtab-CSRF':'bad'},body:'{}'});assert.equal(denied.status,403);
  report.accounts.push({username:account.username,enabled:apps.notesV2,cursor:snapshot.serverTime,updates:snapshot.updates.length,deletes:snapshot.deletes.length,csrfRejected:true});
 }finally{assert.equal((await fetch(origin+'/dtab/auth/logout',{method:'POST',headers})).status,200);}
}
await writeFile(new URL('artifacts/itab-2.3.31/notes-v2-live-http.json',root),JSON.stringify(report,null,2));console.log(report);
