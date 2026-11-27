// Real PG + actual management handlers, synthetic records in a NEW test DB only.
// Does not connect to, migrate or modify the current 18149 business database.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {randomBytes} from 'node:crypto';
import {createAdmin} from '../source/webos/ddli-lite/src/admin.mjs';
import {createAuth} from '../source/webos/ddli-lite/src/auth.mjs';
import {createWallpapers} from '../source/webos/ddli-lite/src/wallpapers.mjs';
import {createPublic} from '../source/webos/ddli-lite/src/public.mjs';
import {createAdminHandler} from '../source/webos/ddli-lite/src/admin-handler.mjs';
import {csrfFor} from '../source/webos/ddli-api/src/lib/contracts.mjs';
const root=new URL('../',import.meta.url),require=createRequire(new URL('source/webos/ddli-lite/package.json',root));
const {Pool}=require('pg'),bcrypt=require('bcryptjs');
const owner=JSON.parse(await readFile(new URL('runtime/local2331/owner.json',root),'utf8'));
assert.equal(owner.container,'ddlitab-2331-pg');assert.equal(owner.volume,'ddlitab-2331-pg-data');
const inspected=spawnSync('docker',['inspect',owner.container],{encoding:'utf8',windowsHide:true,timeout:10000});assert.equal(inspected.status,0);
const container=JSON.parse(inspected.stdout)[0];assert.equal(container.Config.Labels.project,'ddlitab-2331');assert.ok(container.Mounts.some(m=>m.Name===owner.volume));
assert.deepEqual(container.HostConfig.PortBindings['5432/tcp'],[{HostIp:'127.0.0.1',HostPort:'15439'}]);
const database='ddli_lite_wallcheck_'+Date.now()+'_'+randomBytes(3).toString('hex');
const created=spawnSync('docker',['exec',owner.container,'createdb','-U','postgres',database],{windowsHide:true,timeout:10000});assert.equal(created.status,0);
const pool=new Pool({host:'127.0.0.1',port:15439,user:'postgres',password:owner.adminPassword,database});
const origin='http://127.0.0.1:18149',secret=randomBytes(32).toString('hex'),tokens=[];
const report={checkedAt:new Date().toISOString(),database,passed:false,realPostgres:true,inProcessRequestHandlers:true,currentBusinessDatabaseUsed:false,testDatabaseRetained:true};
try{
 for(const file of ['schema.sql','migrations/003-admin.sql','migrations/006-public-websites.sql','migrations/007-website-categories.sql','migrations/008-site-basics.sql','migrations/009-public-wallpapers.sql'])await pool.query(await readFile(new URL('source/webos/ddli-lite/'+file,root),'utf8'));
 const password=randomBytes(18).toString('hex'),hash=await bcrypt.hash(password,12);
 await pool.query("INSERT INTO aitab_lite.members(id,username,nickname,password_hash) VALUES('admin','fixtureadmin','管理员',$1),('friend','fixturefriend','朋友',$1)",[hash]);
 await pool.query("INSERT INTO aitab_lite.administrators(member_id) VALUES('admin')");
 const auth=createAuth({pool}),admin=createAdmin({pool}),service=createWallpapers({pool});
 const a=await auth.login('fixtureadmin',password),b=await auth.login('fixturefriend',password);tokens.push(a.token,b.token);
 const handle=createAdminHandler({admin,origin,csrfSecret:secret});
 async function request(path,token=a.token,method='GET',body,csrf=true){
  const response=await handle(new Request(origin+path,{method,headers:{Cookie:'ddli_web_token='+token,Origin:origin,'Content-Type':'application/json','X-Dtab-Client':'newtab-v1',...(csrf?{'X-Dtab-CSRF':csrfFor(token,secret)}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})}));
  return {status:response.status,body:await response.json()};
 }

 const value={name:'Dual wallpaper',raw:'https://example.test/image.jpg?x=1,2',thumb:'',categories:['nature','art'],published:true};
 const call=(query)=>request('/dtab/admin/wallpapers'+query);
 assert.equal((await request('/dtab/admin/wallpapers','')).status,401);
 assert.equal((await request('/dtab/admin/wallpapers',b.token)).status,403);
 assert.equal((await request('/dtab/admin/wallpapers',a.token,'POST',value,false)).status,403);
 assert.equal((await request('/dtab/admin/wallpapers',b.token,'POST',value)).status,403);
 const created=await request('/dtab/admin/wallpapers',a.token,'POST',value);assert.equal(created.status,200);const id=created.body.data.id;
 const first=(await pool.query('SELECT first_published_at FROM aitab_lite.public_wallpapers WHERE id=$1',[id])).rows[0].first_published_at;
 for(let i=0;i<42;i++)assert.equal((await request('/dtab/admin/wallpapers',a.token,'POST',{...value,name:'Filler '+i,categories:[],published:i!==0})).status,200);
 assert.equal((await call('')).body.data.total,43);assert.equal((await call('')).body.data.items.length,20);
 assert.equal((await call('?category=nature&status=published&q=Dual')).body.data.total,1);
 assert.equal((await call('?category=art')).body.data.total,1);
 assert.equal((await call('?status=unpublished')).body.data.total,1);
 assert.equal((await call('?page=999')).body.data.page,3);
 assert.equal((await call('?q=absent&page=999')).body.data.page,1);
 for(const query of ['?page=0','?pageSize=101','?category=invalid','?status=bad'])assert.equal((await call(query)).status,400);
 for(const payload of [{...value,raw:'javascript:alert(1)'},{...value,categories:['art','art']},{...value,categories:['invalid']},{...value,hotRank:1}])assert.equal((await request('/dtab/admin/wallpapers',a.token,'POST',payload)).status,400);
 for(const published of [false,true])assert.equal((await request('/dtab/admin/wallpapers/'+id,a.token,'PUT',{...value,name:'Edited',published})).status,200);
 assert.deepEqual((await pool.query('SELECT first_published_at FROM aitab_lite.public_wallpapers WHERE id=$1',[id])).rows[0].first_published_at,first);
 assert.equal((await call('?q=Edited')).body.data.total,1);
 const imported=['a'.repeat(24),'b'.repeat(24)];
 for(let i=0;i<2;i++)await pool.query('INSERT INTO aitab_lite.public_wallpapers(id,name,raw,categories,published,latest_rank,hot_rank) VALUES($1,$2,$3,$4,true,$5,$6)',[imported[i],'Imported '+i,value.raw,['nature'],i,1-i]);
 const pub=createPublic({origin,wallpapers:service,fetchImpl:()=>{throw Error('Unexpected upstream request');}});
 async function list(query){const r=await pub.handle(new Request(origin+'/wallpaper/list?'+query));assert.equal(r.status,200);return r.json();}
 const latest=await list('size=100'),hot=await list('sortKey=useTotal&size=100');
 assert.deepEqual(latest.data.slice(-2).map(r=>r._id),imported);
 assert.deepEqual(hot.data.slice(0,2).map(r=>r._id),[...imported].reverse());
 assert.equal(latest.count,44);assert.ok(latest.data.every(r=>r.thumb===r.raw));
 const seed='1793609407159',r1=await list('sortKey=random&_t='+seed),r1again=await list('sortKey=random&_t='+seed),r2=await list('sortKey=random&_t='+seed+'&page=2');
 assert.deepEqual(r1,r1again);assert.equal(new Set([...r1.data,...r2.data].map(r=>r._id)).size,32);
 const category=await list('category=art');assert.equal(category.count,1);
 assert.equal((await pub.handle(new Request(origin+'/wallpaper/main-category'))).status,200);
 assert.equal((await pub.handle(new Request(origin+'/wallpaper/list?category=bad'))).status,400);
 assert.equal((await request('/dtab/admin/wallpapers/'+id,a.token,'DELETE')).status,405);
 assert.equal((await service.random()).code,200);
 await pool.query('UPDATE aitab_lite.public_wallpapers SET published=false');
 assert.equal((await list('')).count,0);assert.deepEqual(await service.random(),{code:200,data:'',thumb:''});
 report.filtersPagination=true;report.authorizationAndCSRF=true;report.latestHotAndShuffle=true;report.firstPublicationStable=true;report.emptyLibrary=true;report.passed=true;

}finally{
 for(const token of tokens)await createAuth({pool}).logout(token);
 await pool.end();await writeFile(new URL('artifacts/itab-2.3.31/wallpapers-isolated.json',root),JSON.stringify(report,null,2)+'\n');
}
console.log(report);
