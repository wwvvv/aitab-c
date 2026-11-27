import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const root=new URL('../',import.meta.url),file=new URL('artifacts/itab-2.3.31/notes-close-recovery.json',root);
const report=JSON.parse(await readFile(file,'utf8')),phase=process.argv[2];
assert.ok(['offline','closed','reopened'].includes(phase));
const origin='http://127.0.0.1:18148',account=JSON.parse(await readFile(new URL('runtime/local2331/accounts.json',root),'utf8')).find(a=>a.username==='localadmin');
const login=await fetch(origin+'/dtab/auth/login',{method:'POST',headers:{Origin:origin,'X-Dtab-Client':'newtab-v1','Content-Type':'application/json'},body:JSON.stringify(account)});assert.equal(login.status,200);
const {data}=await login.json(),headers={Origin:origin,'X-Dtab-Client':'newtab-v1','Content-Type':'application/json',Cookie:login.headers.get('set-cookie').split(';')[0],'X-Dtab-CSRF':data.csrfToken};
try{
 const response=await fetch(origin+'/dtab/notes/sync',{method:'POST',headers,body:'{"since":0}'});assert.equal(response.status,200);
 const value=(await response.json()).data,note=value.updates.find(n=>n.id===report.id);assert.ok(note);assert.equal(note.title,report.title);
 const marker='离线关页后重新打开，应自动补传这行。',present=note.content.includes(marker);
 if(phase==='reopened'){assert.ok(present);assert.ok(note.version>report.version);}else{assert.equal(present,false);assert.equal(note.version,report.version);}
 report.observations??=[];report.observations.push({phase,timestamp:new Date().toISOString(),version:note.version,cursor:value.serverTime,markerPresent:present});
 await writeFile(file,JSON.stringify(report,null,2));console.log(report.observations.at(-1));
}finally{assert.equal((await fetch(origin+'/dtab/auth/logout',{method:'POST',headers})).status,200);}
