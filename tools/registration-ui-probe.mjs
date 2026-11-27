import assert from 'node:assert/strict';import {readFile,writeFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url),origin='http://127.0.0.1:18148',file=new URL('runtime/local2331/registration-ui-state.json',root);
const mode=process.argv[2];assert.ok(['open','restore'].includes(mode));const account=JSON.parse(await readFile(new URL('runtime/local2331/accounts.json',root),'utf8'))[0];
const login=await fetch(origin+'/dtab/auth/login',{method:'POST',headers:{Origin:origin,'X-Dtab-Client':'newtab-v1','Content-Type':'application/json'},body:JSON.stringify(account)});assert.equal(login.status,200);const auth=(await login.json()).data;
const headers={Origin:origin,'X-Dtab-Client':'newtab-v1','Content-Type':'application/json',Cookie:login.headers.get('set-cookie').split(';')[0],'X-Dtab-CSRF':auth.csrfToken};
async function call(path,method='GET',body){const response=await fetch(origin+path,{method,headers,...(body?{body:JSON.stringify(body)}:{})});assert.equal(response.status,200);return (await response.json()).data;}
try{
 const current=await call('/dtab/admin/settings');
 if(mode==='open'){
  let prior;try{prior=JSON.parse(await readFile(file,'utf8'))}catch(error){if(error.code!=='ENOENT')throw error};assert.ok(!prior?.active,'Previous probe must be restored');assert.equal(current.registration_open,false);
  await writeFile(file,JSON.stringify({active:true,original:false,openedRevision:Number(current.revision)+1}));
  await call('/dtab/admin/settings','PUT',{expectedRevision:Number(current.revision),registrationOpen:true});console.log('Local registration temporarily opened for UI verification; restore required.');
 }else{
  const state=JSON.parse(await readFile(file,'utf8'));assert.equal(state.active,true);assert.equal(Number(current.revision),state.openedRevision,'Settings changed during probe; do not overwrite');
  await call('/dtab/admin/settings','PUT',{expectedRevision:Number(current.revision),registrationOpen:state.original});await writeFile(file,JSON.stringify({...state,active:false}));console.log('Registration restored to closed.');
 }
}finally{await call('/dtab/auth/logout','POST',{});}
