import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import pg from 'pg';
import {createAppCenterStats} from '../src/app-center-stats.mjs';

// The fixture is opt-in and must be the disposable loopback database.
test('PostgreSQL stats are atomic, authenticated, bounded and least-privileged',async()=>{
 const runtimeUrl=new URL(process.env.DDLI_LITE_TEST_DB),adminUrl=new URL(process.env.DDLI_LITE_TEST_ADMIN);
 assert.equal(runtimeUrl.hostname,'127.0.0.1');assert.equal(runtimeUrl.pathname,'/ddli_lite_fixture');
 assert.equal(adminUrl.hostname,'127.0.0.1');assert.equal(adminUrl.pathname,runtimeUrl.pathname);
 assert.equal(adminUrl.port,runtimeUrl.port);
 const pool=new pg.Pool({connectionString:runtimeUrl.href,max:12}),admin=new pg.Pool({connectionString:adminUrl.href,max:2});
 const ids=Array.from({length:3},()=>randomUUID()),tokens=ids.map(()=>randomBytes(32).toString('base64url'));
 const hash=t=>createHash('sha256').update(t).digest('hex');
 const web='web-'+randomBytes(12).toString('hex'),hiddenWeb='web-'+randomBytes(12).toString('hex');
 const widgetId=randomBytes(12).toString('hex'),widget='widget-'+widgetId;
 const keys=[web,hiddenWeb,widget];
 try{
  for(let i=0;i<ids.length;i++){
   await admin.query('INSERT INTO aitab_lite.members(id) VALUES($1)',[ids[i]]);
   await admin.query("INSERT INTO aitab_lite.sessions(token_hash,member_id,expires_at) VALUES($1,$2,clock_timestamp()+interval '1 hour')",[hash(tokens[i]),ids[i]]);
  }
  await admin.query("INSERT INTO aitab_lite.public_widgets(id,original,name,sort_order,published) VALUES($1,'{}'::jsonb,'Fixture',0,true)",[widgetId]);
  await admin.query(`INSERT INTO aitab_lite.app_center_apps(id,name,description,url,allow_iframe,show_cursor,featured,tags,icon_url,cover_image,media,is_live,published,sort_order)
   VALUES($1,'Fixture','','https://example.test/',true,true,false,'{}','','','{}',true,true,0),($2,'Hidden','','https://example.test/',true,true,false,'{}','','','{}',false,false,0)`,[web,hiddenWeb]);
  const stats=createAppCenterStats({pool});
  const initial=await stats.summary(null);assert.equal(initial.authenticated,false);assert.deepEqual(initial.mine,{});assert.deepEqual(initial.acquired,{});assert.equal(initial.items[web],undefined);
  await assert.rejects(stats.addApp('bad'),{status:400});
  await assert.rejects(stats.addApp(hiddenWeb),{status:404});
  await assert.rejects(stats.addApp(web),{status:404});
  await assert.rejects(stats.rate(tokens[0],web,4),{status:404});
  await assert.rejects(stats.addApp('web-'+randomBytes(12).toString('hex')),{status:404});
  await assert.rejects(stats.addApp('widget-'+randomBytes(12).toString('hex')),{status:404});
  await assert.rejects(stats.rate(tokens[0],hiddenWeb,4),{status:404});
  await assert.rejects(stats.rate(tokens[0],web,0),{status:400});
  await assert.rejects(stats.rate(tokens[0],web,2.5),{status:400});
  await assert.rejects(stats.rate('',web,4),{status:401});
  const adds=await Promise.all(Array.from({length:50},()=>stats.addApp(widget)));
  assert.deepEqual(adds.map(x=>x.adds).sort((a,b)=>a-b),Array.from({length:50},(_,i)=>i+1));
  await Promise.all(Array.from({length:12},(_,i)=>stats.rate(tokens[0],widget,i%5+1)));
  await stats.rate(tokens[0],widget,5);
  await stats.rate(tokens[1],widget,2);
  const third=await stats.rate(tokens[2],widget,3);
  assert.deepEqual(third,{key:widget,rating:3,ratingCount:3,ratingAverage:3.33});
  let summary=await stats.summary(tokens[0]);
  assert.equal(summary.authenticated,true);assert.deepEqual(summary.items[widget],{adds:50,ratingCount:3,ratingAverage:3.33});assert.equal(summary.mine[widget],5);
  assert.equal((await stats.summary(tokens[1])).mine[widget],2);
  await stats.rate(tokens[0],widget,1);
  summary=await stats.summary(tokens[0]);assert.deepEqual(summary.items[widget],{adds:50,ratingCount:3,ratingAverage:2});assert.equal(summary.mine[widget],1);
  assert.equal(Number((await admin.query('SELECT count(*) FROM aitab_lite.app_center_ratings WHERE app_key=$1',[widget])).rows[0].count),3);
  const owned=await Promise.all(Array.from({length:12},()=>stats.addApp(widget,tokens[0])));
  for(const result of owned)assert.deepEqual(result,{key:widget,adds:51,acquired:{name:'Fixture'}});
  assert.deepEqual((await stats.summary(tokens[0])).acquired,{[widget]:'Fixture'});
  assert.deepEqual((await stats.summary(tokens[1])).acquired,{});
  await admin.query("UPDATE aitab_lite.public_widgets SET name='Renamed' WHERE id=$1",[widgetId]);
  assert.deepEqual(await stats.addApp(widget,tokens[0]),{key:widget,adds:51,acquired:{name:'Fixture'}});
  assert.deepEqual(await stats.addApp(widget,tokens[1]),{key:widget,adds:52,acquired:{name:'Renamed'}});
  assert.deepEqual((await stats.summary(tokens[1])).acquired,{[widget]:'Renamed'});
  await admin.query('UPDATE aitab_lite.public_widgets SET published=false WHERE id=$1',[widgetId]);
  await assert.rejects(stats.addApp(widget),{status:404});
  await assert.rejects(stats.rate(tokens[0],widget,3),{status:404});
  assert.deepEqual((await stats.summary(tokens[0])).acquired,{[widget]:'Fixture'});
  await admin.query('UPDATE aitab_lite.sessions SET revoked=true WHERE token_hash=$1',[hash(tokens[0])]);
  await assert.rejects(stats.rate(tokens[0],web,3),{status:401});
  const revoked=await stats.summary(tokens[0]);assert.equal(revoked.authenticated,false);assert.deepEqual(revoked.mine,{});assert.deepEqual(revoked.acquired,{});
  await admin.query('UPDATE aitab_lite.members SET disabled=true WHERE id=$1',[ids[1]]);
  await assert.rejects(stats.rate(tokens[1],web,3),{status:401});
  assert.deepEqual((await stats.summary(tokens[1])).mine,{});
  await admin.query("UPDATE aitab_lite.sessions SET expires_at=clock_timestamp()-interval '1 second' WHERE token_hash=$1",[hash(tokens[2])]);
  await assert.rejects(stats.rate(tokens[2],web,3),{status:401});
  assert.deepEqual((await stats.summary(tokens[2])).mine,{});
  const role=(await pool.query('SELECT current_user AS name')).rows[0].name;
  const privileges=(await admin.query(`SELECT
   has_table_privilege($1,'aitab_lite.app_center_stats','SELECT') AS stats_read,
   has_table_privilege($1,'aitab_lite.app_center_stats','DELETE') AS stats_delete,
   has_table_privilege($1,'aitab_lite.app_center_ratings','SELECT') AS ratings_read,
   has_table_privilege($1,'aitab_lite.app_center_ratings','DELETE') AS ratings_delete,
   has_column_privilege($1,'aitab_lite.app_center_ratings','owner_id','UPDATE') AS owner_update,
   has_column_privilege($1,'aitab_lite.app_center_ratings','rating','UPDATE') AS rating_update`,[role])).rows[0];
  assert.deepEqual(privileges,{stats_read:true,stats_delete:false,ratings_read:true,ratings_delete:true,owner_update:false,rating_update:true});
  await assert.rejects(pool.query('UPDATE aitab_lite.app_center_acquisitions SET name=$1 WHERE app_key=$2',['Forged',widget]),{code:'42501'});
  await assert.rejects(admin.query('INSERT INTO aitab_lite.app_center_stats(app_key,add_count) VALUES($1,-1)',[hiddenWeb]),{code:'23514'});
  await assert.rejects(admin.query('INSERT INTO aitab_lite.app_center_ratings(app_key,owner_id,rating) VALUES($1,$2,6)',[hiddenWeb,ids[0]]),{code:'23514'});
 }finally{
  try{
   await admin.query('DELETE FROM aitab_lite.app_center_acquisitions WHERE app_key=ANY($1::text[])',[keys]);
   await admin.query('DELETE FROM aitab_lite.app_center_ratings WHERE app_key=ANY($1::text[])',[keys]);
   await admin.query('DELETE FROM aitab_lite.app_center_stats WHERE app_key=ANY($1::text[])',[keys]);
   await admin.query('DELETE FROM aitab_lite.public_widgets WHERE id=$1',[widgetId]);
   await admin.query('DELETE FROM aitab_lite.app_center_apps WHERE id=ANY($1::text[])',[[web,hiddenWeb]]);
   await admin.query('DELETE FROM aitab_lite.sessions WHERE member_id=ANY($1::text[])',[ids]);
   await admin.query('DELETE FROM aitab_lite.members WHERE id=ANY($1::text[])',[ids]);
  }finally{await pool.end();await admin.end();}
 }
});
