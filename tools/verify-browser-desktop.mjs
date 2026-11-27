// Read-only document verification of changes made through the original iTab UI.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url),origin='http://127.0.0.1:18148';
const accounts=JSON.parse(await readFile(new URL('runtime/local2331/accounts.json',root),'utf8'));
function objects(value){if(!value||typeof value!=='object')return [];return [value,...Object.values(value).flatMap(objects)];}
const result={timestamp:new Date().toISOString(),readOnlyDocuments:true};
for(const username of ['localadmin','localfriend']){
 const account=accounts.find(a=>a.username===username);assert.ok(account);
 const login=await fetch(origin+'/dtab/auth/login',{method:'POST',headers:{Origin:origin,'X-Dtab-Client':'newtab-v1','Content-Type':'application/json'},body:JSON.stringify(account)});assert.equal(login.status,200);
 const data=(await login.json()).data,headers={Origin:origin,'X-Dtab-Client':'newtab-v1',Cookie:login.headers.get('set-cookie').split(';')[0],'X-Dtab-CSRF':data.csrfToken};
 try{
  const response=await fetch(origin+'/dtab/desktop',{headers});assert.equal(response.status,200);
  const document=(await response.json()).data;
  const nodes=objects(document.desktop.navConfig);
  const icon=nodes.find(o=>Object.values(o).includes('DDLI 网址编辑验收'));
  const group=nodes.find(o=>Object.values(o).includes('验收主页'));
  const addedGroup=nodes.find(o=>Object.values(o).includes('空分组验收'));
  const wallpaperSaved=JSON.stringify(document.desktop.baseConfig).includes('20260929431inl.png');
  if(username==='localfriend'){
   assert.ok(icon,'Edited browser icon missing from server');
   assert.ok(Object.values(icon).includes('https://example.com/ddli-edited-check'),'Edited URL missing from the same icon');
   assert.ok(group,'Edited browser group missing from server');
   assert.ok(addedGroup,'New browser group missing from server');
   assert.ok(wallpaperSaved,'Selected browser wallpaper missing from server');
   result.friend={revision:document.revision,editedIconPersisted:true,editedURLPersisted:true,editedGroupPersisted:true,addedGroupPersisted:true,wallpaperPersisted:true};
  }else{
   assert.equal(icon,undefined);assert.equal(group,undefined);
   assert.equal(addedGroup,undefined);
   assert.equal(wallpaperSaved,false);
   result.admin={revision:document.revision,friendChangesAbsent:true};
  }
 }finally{const logout=await fetch(origin+'/dtab/auth/logout',{method:'POST',headers});assert.equal(logout.status,200);}
}
await writeFile(new URL('artifacts/itab-2.3.31/browser-desktop-server.json',root),JSON.stringify(result,null,2));
console.log(result);
