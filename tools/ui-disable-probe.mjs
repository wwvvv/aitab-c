// Observe a real session while the administrator uses the local Vben buttons.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const root=new URL('../',import.meta.url),origin='http://127.0.0.1:18148';
const file=new URL('runtime/local2331/ui-disable-probe.json',root);
const account=JSON.parse(await readFile(new URL('runtime/local2331/accounts.json',root),'utf8')).find(a=>a.username==='localfriend');
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
async function login(){
 const response=await fetch(origin+'/dtab/auth/login',{method:'POST',headers:{Origin:origin,'X-Dtab-Client':'newtab-v1','Content-Type':'application/json'},body:JSON.stringify(account)});assert.equal(response.status,200);
 const body=await response.json();return {Origin:origin,'X-Dtab-Client':'newtab-v1',Cookie:response.headers.get('set-cookie').split(';')[0],'X-Dtab-CSRF':body.data.csrfToken};
}
async function documents(headers){const result={};for(const kind of ['desktop','apps']){const r=await fetch(origin+'/dtab/'+kind,{headers});assert.equal(r.status,200);result[kind]=hash((await r.json()).data);}return result;}
const mode=process.argv[2];
if(mode==='prepare'){
 const prior=await readFile(file,'utf8').then(JSON.parse).catch(e=>{if(e.code!=='ENOENT')throw e;return null;});
 assert.ok(!prior?.active,'Finish the existing probe first');
 const headers=await login(),before=await documents(headers);
 await writeFile(file,JSON.stringify({active:true,headers,before}),{mode:0o600});console.log('Friend session prepared; use Vben to disable localfriend.');
}else{
 const state=JSON.parse(await readFile(file,'utf8'));assert.equal(state.active,true);
 for(const path of ['/dtab/auth/session','/dtab/desktop','/dtab/apps'])assert.equal((await fetch(origin+path,{headers:state.headers})).status,401,'Old session must remain rejected');
 if(mode==='disabled'){
  const r=await fetch(origin+'/dtab/auth/login',{method:'POST',headers:{Origin:origin,'X-Dtab-Client':'newtab-v1','Content-Type':'application/json'},body:JSON.stringify(account)});assert.equal(r.status,401);
  state.disabledVerified=true;await writeFile(file,JSON.stringify(state),{mode:0o600});console.log('UI disable revoked session, blocked documents and new login.');
 }else if(mode==='restored'){
  assert.equal(state.disabledVerified,true);const headers=await login();
  try{assert.deepEqual(await documents(headers),state.before);}finally{await fetch(origin+'/dtab/auth/logout',{method:'POST',headers});}
  await writeFile(file,JSON.stringify({active:false}),{mode:0o600});
  await writeFile(new URL('artifacts/itab-2.3.31/admin-ui-disable.json',root),JSON.stringify({timestamp:new Date().toISOString(),uiDisableVerified:true,oldSessionStillRejectedAfterRestore:true,freshLoginWorks:true,desktopAndAppsUnchanged:true},null,2));console.log('UI restore permits fresh login only; desktop and apps unchanged.');
 }else throw Error('Use prepare, disabled or restored');
}
