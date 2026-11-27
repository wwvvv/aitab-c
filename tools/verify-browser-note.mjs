import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url),origin='http://127.0.0.1:18148';
const accounts=JSON.parse(await readFile(new URL('runtime/local2331/accounts.json',root),'utf8'));const result={};
for(const [index,account] of accounts.entries()){
 const response=await fetch(origin+'/dtab/auth/login',{method:'POST',headers:{Origin:origin,'X-Dtab-Client':'newtab-v1','Content-Type':'application/json'},body:JSON.stringify(account)});assert.equal(response.status,200);
 const body=await response.json(),headers={Origin:origin,'X-Dtab-Client':'newtab-v1',Cookie:response.headers.get('set-cookie').split(';')[0],'X-Dtab-CSRF':body.data.csrfToken};
 try{
  const r=await fetch(origin+'/dtab/apps',{headers});assert.equal(r.status,200);const doc=(await r.json()).data;
  const note=doc.apps.notes.find(n=>n.title==='DDLI 2331 浏览器保存验收');
  if(index===0){assert.ok(note,'Browser note missing from server');assert.equal(note.content,'本项目专用测试便签：刷新后应保留，其他用户不应看到。');result.browserNotePersisted=true;result.revision=doc.revision;}
  else{assert.equal(note,undefined);result.friendDoesNotSeeNote=true;}
 }finally{await fetch(origin+'/dtab/auth/logout',{method:'POST',headers});}
}
await writeFile(new URL('artifacts/itab-2.3.31/browser-note-server.json',root),JSON.stringify(result,null,2));console.log(result);
