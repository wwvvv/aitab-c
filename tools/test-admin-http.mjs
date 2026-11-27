import assert from 'node:assert/strict';import {readFile,writeFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url),origin=JSON.parse(await readFile(new URL('runtime/local2331/config.json',root),'utf8')).DDLI_LITE_ORIGIN;
assert.equal(origin,'http://127.0.0.1:18148');
const accounts=JSON.parse(await readFile(new URL('runtime/local2331/accounts.json',root),'utf8'));const sessions=[];const result={};
try{
 for(const account of accounts){const response=await fetch(origin+'/dtab/auth/login',{method:'POST',headers:{Origin:origin,'X-Dtab-Client':'newtab-v1','Content-Type':'application/json'},body:JSON.stringify(account)});assert.equal(response.status,200);const body=await response.json();sessions.push({Cookie:response.headers.get('set-cookie').split(';')[0],'X-Dtab-CSRF':body.data.csrfToken,Origin:origin,'X-Dtab-Client':'newtab-v1','Content-Type':'application/json'});}
 assert.equal((await fetch(origin+'/dtab/admin/users')).status,401);result.anonymousDenied=true;
 assert.equal((await fetch(origin+'/dtab/admin/users',{headers:sessions[1]})).status,403);result.userDenied=true;
 const users=await fetch(origin+'/dtab/admin/users',{headers:sessions[0]});assert.equal(users.status,200);const rows=(await users.json()).data;assert.ok(rows.some(x=>x.username==='localadmin'&&x.administrator));assert.ok(rows.every(x=>!Object.hasOwn(x,'password_hash')));result.adminList=true;
 const settings=await fetch(origin+'/dtab/admin/settings',{headers:sessions[0]});assert.equal(settings.status,200);const data=(await settings.json()).data;
 const bad={...sessions[0]};delete bad['X-Dtab-CSRF'];assert.equal((await fetch(origin+'/dtab/admin/settings',{method:'PUT',headers:bad,body:JSON.stringify({expectedRevision:Number(data.revision),registrationOpen:false})})).status,403);result.csrfDenied=true;
 const update=await fetch(origin+'/dtab/admin/settings',{method:'PUT',headers:sessions[0],body:JSON.stringify({expectedRevision:Number(data.revision),registrationOpen:false})});assert.equal(update.status,200);result.settingsWrite=true;
 assert.equal((await fetch(origin+'/dtab/admin/settings',{method:'PUT',headers:sessions[0],body:JSON.stringify({expectedRevision:Number(data.revision),registrationOpen:false})})).status,409);result.settingsConflict=true;
}finally{for(const headers of sessions)await fetch(origin+'/dtab/auth/logout',{method:'POST',headers});}
await writeFile(new URL('artifacts/itab-2.3.31/admin-http.json',root),JSON.stringify(result,null,2));console.log(result);
