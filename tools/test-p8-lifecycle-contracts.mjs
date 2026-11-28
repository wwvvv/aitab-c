// Local acceptance only. All database reads use the dedicated local fixture;
// all test mutations target connection-local TEMP tables and are rolled back.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {mock} from 'node:test';
import {buildZip,manifest} from './p8-package.mjs';
import {assertInspectable,inspectPackage} from '../source/workers/src/packages/inspect.mjs';
import {updateCandidate,createPreviewTicket,consumePreviewTicket,publishRelease} from '../source/workers/src/pg/publication.mjs';
const mib=1024*1024;
const base=[{name:'aitab.manifest.json',data:manifest()},{name:'index.html',data:'<title>Fixture</title>'}];
const overhead=base.reduce((n,e)=>n+Buffer.byteLength(e.data),0);
const block=Buffer.alloc(64*mib+1);
const stored=sizes=>buildZip([...base,...sizes.map((size,i)=>({name:`assets/${i}.png`,data:block.subarray(0,size)}))]);
const inspectSizes=sizes=>assertInspectable(inspectPackage(stored(sizes))).counts.totalBytes;
assert.equal(inspectSizes([64*mib]),64*mib+overhead);
assert.throws(()=>inspectSizes([64*mib+1]),{code:'ZIP_FILE_TOO_LARGE'});
assert.equal(inspectSizes([64*mib,64*mib,64*mib,8*mib-overhead]),200*mib);
assert.throws(()=>inspectSizes([64*mib,64*mib,64*mib,8*mib-overhead+1]),{code:'ZIP_TOTAL_TOO_LARGE'});
// At exactly 210 MiB the archive reaches the independent unpacked-size check.
const tail=210*mib-stored([0,0,0,0]).length-3*64*mib;
for(const [delta,code] of [[0,'ZIP_TOTAL_TOO_LARGE'],[1,'PACKAGE_TOO_LARGE']]){
  const archive=stored([64*mib,64*mib,64*mib,tail+delta]);
  assert.equal(archive.length,210*mib+delta);assert.throws(()=>inspectPackage(archive),{code});
}
console.log('PASS ordinary stored ZIP: 64/200 MiB and one byte over; upload/checker size gate: 210 MiB and one byte over');

const dsn=process.env.AITAB_DRAFT_TEST_DATABASE_URL,url=new URL(dsn);
assert.ok(['localhost','127.0.0.1'].includes(url.hostname)&&url.pathname==='/aitab_s6_draftcheck');
const {Client}=createRequire(new URL('../source/workers/package.json',import.meta.url))('pg');
const db=new Client({connectionString:dsn});await db.connect();const query=db.query.bind(db);
const env={HYPERDRIVE_DIRECT:{connectionString:dsn},APP_ORIGIN:'http://localhost:19442',APP_RUNTIME_DOMAIN:'http://127.0.0.1:19443'};
try{
  await query('BEGIN');
  for(const table of ['catalog_apps','catalog_releases','release_reviews','preview_tickets','publication_events']){
    await query(`CREATE TEMP TABLE ${table} ON COMMIT DROP AS SELECT * FROM aitab_lite.${table} WITH NO DATA`);
  }
  await query("INSERT INTO pg_temp.catalog_apps SELECT * FROM aitab_lite.catalog_apps WHERE app_id='example.counter'");
  await query("INSERT INTO pg_temp.catalog_releases SELECT * FROM aitab_lite.catalog_releases WHERE app_id='example.counter' AND version='1.0.1'");
  await query('INSERT INTO pg_temp.release_reviews SELECT v.* FROM aitab_lite.release_reviews v JOIN pg_temp.catalog_releases USING(release_id)');
  const {rows:[r]}=await query('SELECT r.*,a.developer_id FROM pg_temp.catalog_releases r JOIN pg_temp.catalog_apps a USING(app_id)');
  assert.equal(r.status,'published');const actorId=r.developer_id,releaseId=r.release_id;
  // Isolate the lifecycle SQL without replacing its conditions with JavaScript.
  mock.method(Client.prototype,'connect',async()=>{});mock.method(Client.prototype,'end',async()=>{});
  mock.method(Client.prototype,'query',(sql,args)=>query(({BEGIN:'SAVEPOINT lifecycle',COMMIT:'RELEASE SAVEPOINT lifecycle',ROLLBACK:'ROLLBACK TO SAVEPOINT lifecycle'})[sql]??sql.replaceAll('aitab_lite.','pg_temp.'),args));
  await assert.rejects(updateCandidate(env,{actorId,releaseId,input:{nicknameAuth:true}}),{code:'RELEASE_STATE'});
  await query("UPDATE pg_temp.catalog_releases SET status='candidate'");
  await updateCandidate(env,{actorId,releaseId,input:{nicknameAuth:!r.nickname_auth}});
  await assert.rejects(publishRelease(env,{actorId,releaseId}),{code:'RELEASE_STATE'});
  const issue=()=>createPreviewTicket(env,{actorId,releaseId});
  const redeem=(t,extra={})=>consumePreviewTicket(env,{actorId,ticketId:t.ticketId,secret:t.secret,...extra});
  const old=await issue(),current=await issue();
  assert.ok(new URL(current.previewUrl).hash.slice(1)===current.secret);
  await assert.rejects(redeem(old),{code:'PREVIEW_CONSUMED'});
  await assert.rejects(redeem(current,{actorId:'another-fixture'}),{code:'PREVIEW_OWNER'});
  await assert.rejects(redeem(current,{audience:'reviewer'}),{code:'PREVIEW_AUDIENCE'});
  const grant=await redeem(current);assert.equal(grant.grant,'preview');assert.deepEqual(grant.permissions,[]);
  await assert.rejects(redeem(current),{code:'PREVIEW_CONSUMED'});
  const expired=await issue();await query("UPDATE pg_temp.preview_tickets SET expires_at=now()-interval '1 second' WHERE id=$1",[expired.ticketId]);
  await assert.rejects(redeem(expired),{code:'PREVIEW_EXPIRED'});
  const otherBytes=buildZip(base);let reads=0;
  env.PRIVATE_FILES={get:async()=>{reads++;return {arrayBuffer:async()=>otherBytes};}};
  await query("UPDATE pg_temp.catalog_releases SET status='approved'");
  await assert.rejects(publishRelease(env,{actorId,releaseId}),{code:'PACKAGE_MISMATCH'});assert.equal(reads,1);
  await query('UPDATE pg_temp.catalog_releases SET artifact_hash=$1',[createHash('sha256').update(otherBytes).digest('hex')]);
  await assert.rejects(publishRelease(env,{actorId,releaseId}),{code:'APPROVAL_STALE'});assert.equal(reads,1);
  console.log('PASS real SQL: frozen release; candidate needs approval; changed approval digest and substituted object refused; superseded, wrong owner/audience, consumed and expired preview tickets refused; preview grant has zero permissions');
}finally{mock.restoreAll();try{await query('ROLLBACK');}finally{await db.end();}}
