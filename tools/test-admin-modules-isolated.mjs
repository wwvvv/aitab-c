// Real PG + actual management handlers, synthetic records in a NEW test DB only.
// Does not connect to, migrate or modify the current 18149 business database.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {randomBytes} from 'node:crypto';
import {createAdmin} from '../source/webos/ddli-lite/src/admin.mjs';
import {createAuth} from '../source/webos/ddli-lite/src/auth.mjs';
import {createWebsites} from '../source/webos/ddli-lite/src/websites.mjs';
import {createAdminHandler} from '../source/webos/ddli-lite/src/admin-handler.mjs';
import {csrfFor} from '../source/webos/ddli-api/src/lib/contracts.mjs';
const root=new URL('../',import.meta.url),require=createRequire(new URL('source/webos/ddli-lite/package.json',root));
const {Pool}=require('pg'),bcrypt=require('bcryptjs');
const owner=JSON.parse(await readFile(new URL('runtime/local2331/owner.json',root),'utf8'));
assert.equal(owner.container,'ddlitab-2331-pg');assert.equal(owner.volume,'ddlitab-2331-pg-data');
const inspected=spawnSync('docker',['inspect',owner.container],{encoding:'utf8',windowsHide:true,timeout:10000});assert.equal(inspected.status,0);
const container=JSON.parse(inspected.stdout)[0];assert.equal(container.Config.Labels.project,'ddlitab-2331');assert.ok(container.Mounts.some(m=>m.Name===owner.volume));
assert.deepEqual(container.HostConfig.PortBindings['5432/tcp'],[{HostIp:'127.0.0.1',HostPort:'15439'}]);
const database='ddli_lite_admincheck_'+Date.now()+'_'+randomBytes(3).toString('hex');
const created=spawnSync('docker',['exec',owner.container,'createdb','-U','postgres',database],{windowsHide:true,timeout:10000});assert.equal(created.status,0);
const pool=new Pool({host:'127.0.0.1',port:15439,user:'postgres',password:owner.adminPassword,database});
const origin='http://127.0.0.1:18149',secret=randomBytes(32).toString('hex'),tokens=[];
const report={checkedAt:new Date().toISOString(),database,passed:false,realPostgres:true,inProcessRequestHandlers:true,currentBusinessDatabaseUsed:false,testDatabaseRetained:true};
try{
 for(const file of ['schema.sql','migrations/003-admin.sql','migrations/006-public-websites.sql','migrations/007-website-categories.sql','migrations/008-site-basics.sql'])await pool.query(await readFile(new URL('source/webos/ddli-lite/'+file,root),'utf8'));
 const password=randomBytes(18).toString('hex'),hash=await bcrypt.hash(password,12);
 await pool.query("INSERT INTO aitab_lite.members(id,username,nickname,password_hash) VALUES('admin','fixtureadmin','管理员',$1),('friend','fixturefriend','朋友',$1)",[hash]);
 await pool.query("INSERT INTO aitab_lite.administrators(member_id) VALUES('admin')");
 const auth=createAuth({pool}),admin=createAdmin({pool}),service=createWebsites({pool});
 const a=await auth.login('fixtureadmin',password),b=await auth.login('fixturefriend',password);tokens.push(a.token,b.token);
 const handle=createAdminHandler({admin,origin,csrfSecret:secret});
 async function request(path,token=a.token,method='GET',body,csrf=true){
  const response=await handle(new Request(origin+path,{method,headers:{Cookie:'ddli_web_token='+token,Origin:origin,'Content-Type':'application/json','X-Dtab-Client':'newtab-v1',...(csrf?{'X-Dtab-CSRF':csrfFor(token,secret)}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})}));
  return {status:response.status,body:await response.json()};
 }
 const value={name:'Dual 50% AI',url:'https://example.test/dual',icon:'',categories:['ai','tech'],description:'简介 needle',sortOrder:0,published:true};
 const dual=(await request('/dtab/admin/websites',a.token,'POST',value)).body.data.id;
 for(const record of [{...value,name:'Popular',url:'https://example.test/popular',categories:[],sortOrder:1},{...value,name:'Hidden',url:'https://example.test/hidden',categories:['ai'],published:false},...Array.from({length:41},(_,i)=>({...value,name:'Filler '+String(i).padStart(2,'0'),url:'https://example.test/'+i,categories:['others'],sortOrder:100+i}))])assert.equal((await request('/dtab/admin/websites',a.token,'POST',record)).status,200);
 async function list(query){const r=await request('/dtab/admin/websites?'+query);assert.equal(r.status,200);return r.body.data;}
 assert.equal((await list('')).total,44);assert.equal((await list('')).items.length,20);
 assert.equal((await list('status=published')).total,43);assert.equal((await list('status=unpublished')).total,1);
 assert.equal((await list('category=ai')).total,2);assert.equal((await list('category=tech&status=published')).items[0].id,dual);
 assert.equal((await list('category=popular-only')).total,1);assert.equal((await list('q=NEEDLE&category=ai&status=published')).total,1);
 assert.equal((await list('q=50%25')).total,1);assert.equal((await list('q=_')).total,0);
 const pages=[];for(let page=1;page<=3;page++)pages.push(...(await list('page='+page)).items.map(r=>r.id));assert.equal(new Set(pages).size,44);
 assert.equal((await list('page=10000')).page,3);assert.equal((await list('q=not-found&page=3')).page,1);
 for(const query of ['page=0','pageSize=101','category=unknown','status=bad'])assert.equal((await request('/dtab/admin/websites?'+query)).status,400);
 assert.equal((await request('/dtab/admin/websites',b.token)).status,403);
 assert.equal((await request('/dtab/admin/websites',a.token,'POST',value,false)).status,403);
 assert.equal((await request('/dtab/admin/websites/'+dual,a.token,'PUT',{...value,name:'Edited dual'})).status,200);
 assert.equal((await list('q=Edited&category=tech&status=published')).items[0].id,dual);
 assert.equal((await service.listPublic(new URLSearchParams('type=tech'))).total,1);
 assert.equal((await request('/dtab/admin/websites/'+dual,a.token,'PUT',{...value,name:'Edited dual',published:false})).status,200);
 assert.deepEqual(await list('q=Edited&category=tech&status=published&page=2'),{items:[],total:0,page:1,pageSize:20});
 assert.equal((await service.listPublic(new URLSearchParams('type=tech'))).total,0);
 const createdUser=await admin.create(a.token,{username:'fixturecreated',password});
 const login=await auth.login('fixturecreated',password);tokens.push(login.token);
 await admin.setDisabled(a.token,createdUser.id,true);assert.equal(await auth.session(login.token),null);
 await admin.setDisabled(a.token,createdUser.id,false);assert.equal(await auth.session(login.token),null);
 const replacement=randomBytes(18).toString('hex');await admin.resetPassword(a.token,createdUser.id,replacement);
 await assert.rejects(auth.login('fixturecreated',password),{status:401});const fresh=await auth.login('fixturecreated',replacement);tokens.push(fresh.token);
 await assert.rejects(admin.setDisabled(a.token,a.user.id,true),{status:400});
 await assert.rejects(admin.resetPassword(a.token,a.user.id,replacement),{status:400});
 await assert.rejects(admin.create(b.token,{username:'denied',password}),{status:403});
 report.websiteFiltersAndPagination=true;report.editUnpublishAndPublicContract=true;report.existingAccountOperations=true;report.passed=true;
}finally{
 for(const token of tokens)await createAuth({pool}).logout(token);
 await pool.end();await writeFile(new URL('artifacts/itab-2.3.31/admin-modules-isolated.json',root),JSON.stringify(report,null,2)+'\n');
}
console.log(report);
