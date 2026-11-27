// Real PG + actual management handlers, synthetic records in a NEW test DB only.
// Does not connect to, migrate or modify the current 18149 business database.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {randomBytes} from 'node:crypto';
import {createAdmin} from '../source/webos/ddli-lite/src/admin.mjs';
import {createAuth} from '../source/webos/ddli-lite/src/auth.mjs';
import {createWidgets} from '../source/webos/ddli-lite/src/widgets.mjs';
import {createPublic} from '../source/webos/ddli-lite/src/public.mjs';
import {createAdminHandler} from '../source/webos/ddli-lite/src/admin-handler.mjs';
import {csrfFor} from '../source/webos/ddli-api/src/lib/contracts.mjs';
import {loadDatabaseMigrations} from '../source/webos/ddli-lite/src/cloud-database.mjs';
const root=new URL('../',import.meta.url),require=createRequire(new URL('source/webos/ddli-lite/package.json',root));
const {Pool}=require('pg'),bcrypt=require('bcryptjs');
const owner=JSON.parse(await readFile(new URL('runtime/local2331/owner.json',root),'utf8'));
assert.equal(owner.container,'ddlitab-2331-pg');assert.equal(owner.volume,'ddlitab-2331-pg-data');
const inspected=spawnSync('docker',['inspect',owner.container],{encoding:'utf8',windowsHide:true,timeout:10000});assert.equal(inspected.status,0);
const container=JSON.parse(inspected.stdout)[0];assert.equal(container.Config.Labels.project,'ddlitab-2331');assert.ok(container.Mounts.some(m=>m.Name===owner.volume));
assert.deepEqual(container.HostConfig.PortBindings['5432/tcp'],[{HostIp:'127.0.0.1',HostPort:'15439'}]);
const database='ddli_lite_widgetcheck_'+Date.now()+'_'+randomBytes(3).toString('hex');
const created=spawnSync('docker',['exec',owner.container,'createdb','-U','postgres',database],{windowsHide:true,timeout:10000});assert.equal(created.status,0);
const pool=new Pool({host:'127.0.0.1',port:15439,user:'postgres',password:owner.adminPassword,database});
const origin='http://127.0.0.1:18149',secret=randomBytes(32).toString('hex'),tokens=[];
const report={checkedAt:new Date().toISOString(),database,passed:false,realPostgres:true,inProcessRequestHandlers:true,currentBusinessDatabaseUsed:false,testDatabaseRetained:true};
try{
 for(const migration of await loadDatabaseMigrations())await pool.query(migration.sql);
 await pool.query('DELETE FROM aitab_lite.public_widgets');
 const password=randomBytes(18).toString('hex'),hash=await bcrypt.hash(password,12);
 await pool.query("INSERT INTO aitab_lite.members(id,username,nickname,password_hash) VALUES('admin','fixtureadmin','管理员',$1),('friend','fixturefriend','朋友',$1)",[hash]);
 await pool.query("INSERT INTO aitab_lite.administrators(member_id) VALUES('admin')");
 const auth=createAuth({pool}),admin=createAdmin({pool}),service=createWidgets({pool});
 const a=await auth.login('fixtureadmin',password),b=await auth.login('fixturefriend',password);tokens.push(a.token,b.token);
 const handle=createAdminHandler({admin,origin,csrfSecret:secret});
 async function request(path,token=a.token,method='GET',body,csrf=true){
  const response=await handle(new Request(origin+path,{method,headers:{Cookie:'ddli_web_token='+token,Origin:origin,'Content-Type':'application/json','X-Dtab-Client':'newtab-v1',...(csrf?{'X-Dtab-CSRF':csrfFor(token,secret)}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})}));
  return {status:response.status,body:await response.json()};
 }


 const value={name:'Dual widget',description:'needle',icon:'https://example.test/icon.svg',nativeCategories:['tool','ideas'],sortOrder:3,published:true,featured:true};
 const id='a'.repeat(24),pdf='b'.repeat(24),original={_id:id,component:'clock',type:'component',config:{keep:true},downloadCount:123};
 await pool.query('INSERT INTO aitab_lite.public_widgets(id,original,name,sort_order) VALUES($1,$2,$3,0),($4,$5,$6,1)',[id,original,'Clock',pdf,{component:'pdfConvert',type:'component'},'PDF']);
 const route='/dtab/admin/apps',item=id=>route+'/widget-'+id;
 assert.equal((await request(route,'')).status,401);assert.equal((await request(route,b.token)).status,403);
 for(const method of ['POST','DELETE'])assert.equal((await request(route,a.token,method,value)).status,405);
 assert.equal((await request(item(id),b.token,'PUT',value)).status,403);
 assert.equal((await request(item(id),a.token,'PUT',value,false)).status,403);
 assert.equal((await request(item(pdf),a.token,'PUT',value)).status,409);
 assert.equal((await request(item(id),a.token,'PUT',value)).status,200);
 assert.deepEqual((await pool.query('SELECT original FROM aitab_lite.public_widgets WHERE id=$1',[id])).rows[0].original,original);
 for(const input of [{...value,component:'evil'},{...value,icon:'javascript:1'},{...value,nativeCategories:['tool','tool']}])assert.equal((await request(item(id),a.token,'PUT',input)).status,400);
 const list=async(q='')=>(await request(route+'?kind=native&'+q)).body.data;
 assert.equal((await list('category=utility&q=needle&featured=yes&status=published')).total,1);
 assert.equal((await list('q=absent&page=99')).page,1);
 const publicApi=createPublic({origin,widgets:service,fetchImpl:()=>{throw Error('Unexpected upstream');}});
 const pub=async(q='')=>{const r=await publicApi.handle(new Request(origin+'/widget/list?'+q));assert.equal(r.status,200);return r.json();};
 assert.equal((await pub()).count,1);assert.deepEqual((await pub()).data[0].config,{keep:true});assert.equal((await pub('category=ideas')).data[0].name,value.name);
 assert.equal((await service.random()).data.length,1);
 await request(item(id),a.token,'PUT',{...value,featured:false});assert.equal((await service.random()).data.length,0);
 await request(item(id),a.token,'PUT',{...value,published:false});assert.equal((await pub()).count,0);
 for(let n=0;n<42;n++)await pool.query('INSERT INTO aitab_lite.public_widgets(id,original,name,sort_order,published,recommended) VALUES($1,$2,$3,$4,true,true)',[n.toString(16).padStart(24,'0'),{component:'clock',type:'component'},'Filler '+n,n]);
 assert.equal((await list()).items.length,20);assert.equal((await list('page=999')).page,3);
 const random=await service.random();assert.equal(random.data.length,6);assert.equal(new Set(random.data.map(r=>r._id)).size,6);
 report.catalogEditAndFilters=true;report.originalPayloadPreserved=true;report.recommendationAndVisibility=true;report.permissionsAndPdfDeferred=true;report.passed=true;

}finally{
 for(const token of tokens)await createAuth({pool}).logout(token);
 await pool.end();await writeFile(new URL('artifacts/itab-2.3.31/widgets-isolated.json',root),JSON.stringify(report,null,2)+'\n');
}
console.log(report);
