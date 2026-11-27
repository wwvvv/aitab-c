import assert from 'node:assert/strict';import {readFile,writeFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url),origin='http://127.0.0.1:18148',phase=process.argv[2];
assert.ok(['baseline','offline','online'].includes(phase));
const account=JSON.parse(await readFile(new URL('runtime/local2331/accounts.json',root),'utf8')).find(a=>a.username==='localadmin');
const r=await fetch(origin+'/dtab/auth/login',{method:'POST',headers:{Origin:origin,'X-Dtab-Client':'newtab-v1','Content-Type':'application/json'},body:JSON.stringify(account)});assert.equal(r.status,200);
const {data}=await r.json(),headers={Origin:origin,'X-Dtab-Client':'newtab-v1','Content-Type':'application/json',Cookie:r.headers.get('set-cookie').split(';')[0],'X-Dtab-CSRF':data.csrfToken};
const file=new URL('artifacts/itab-2.3.31/notes-v2-offline.json',root);
try{
 const response=await fetch(origin+'/dtab/notes/sync',{method:'POST',headers,body:'{"since":0}'});assert.equal(response.status,200);
 const snapshot=(await response.json()).data,note=snapshot.updates.find(n=>n.title==='V2 断网重连验收');assert.ok(note);
 assert.ok(note.content.includes('联网基线：此行应先保存到服务端。'));
 const marker='断网新增：恢复网络后应自动补传。';
 const report=phase==='baseline'?{id:note.id,baselineVersion:note.version}:JSON.parse(await readFile(file,'utf8'));
 assert.equal(note.id,report.id);
 if(phase==='online'){assert.ok(note.content.includes(marker));assert.ok(note.version>report.baselineVersion);report.automaticallyResent=true;report.onlineVersion=note.version;}
 else{assert.ok(!note.content.includes(marker));if(phase==='offline'){assert.equal(note.version,report.baselineVersion);report.noServerWriteWhileOffline=true;}}
 report.timestamp=new Date().toISOString();report.lastPhase=phase;await writeFile(file,JSON.stringify(report,null,2));console.log(report);
}finally{await fetch(origin+'/dtab/auth/logout',{method:'POST',headers});}
