// Dedicated local DB only. All synthetic members and scores are rolled back.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {beijingPeriods, createRuntimeServices} from '../source/workers/src/pg/runtime-services.mjs';
const url=new URL(process.env.AITAB_DRAFT_TEST_DATABASE_URL);
const appId=process.env.AITAB_RUNTIME_TEST_APP;
assert.ok(['localhost','127.0.0.1'].includes(url.hostname) && url.pathname==='/aitab_s6_draftcheck' && /^desktop\.[a-f0-9]+$/.test(appId));
const {Client}=createRequire(new URL('../source/workers/package.json',import.meta.url))('pg');
const db=new Client({connectionString:url.href});
await db.connect();
try {
  await db.query('BEGIN');
  const session=(await db.query(`SELECT s.id,s.owner_id,s.release_id FROM aitab_lite.app_sessions s JOIN aitab_lite.app_release_pointer p ON p.app_id=s.app_id AND p.release_id=s.release_id AND p.channel='stable' WHERE s.app_id=$1 AND s.ended_at IS NULL LIMIT 1`,[appId])).rows[0];
  assert.ok(session,'acquired local game with an active session required');
  const claims={appId,releaseId:session.release_id,sessionId:session.id};
  const handler=createRuntimeServices({withClientImpl:(_,fn)=>fn(db)}).find(([,path])=>path.endsWith('/rank/me'))[2];
  const board=5,day=beijingPeriods(Date.now()).all,prefix='qa-rank-'+randomUUID()+'-';
  const rank=async()=>{
    const response=await handler({runtimeServiceClaims:claims,runtimeRateLimited:true,actorId:session.owner_id,request:new Request('http://localhost/',{method:'POST',body:JSON.stringify({...claims,mode:'published',board})})});
    assert.equal(response.status,200);return (await response.json()).data.data;
  };
  assert.equal((await rank()).status,'NOT_PARTICIPATING');
  await db.query(`INSERT INTO aitab_lite.members(id) SELECT $1::text||n FROM generate_series(1,500) n`,[prefix]);
  const score=(users,values)=>db.query(`INSERT INTO aitab_lite.rt_leaderboard_scores(app_id,board,period,period_start,user_id,score) SELECT $1,$2,'all',$3,u,score FROM unnest($4::text[],$5::float8[]) AS t(u,score)`,[appId,board,day,users,values]);
  await score([session.owner_id],[1]);
  await score(Array.from({length:499},(_,i)=>prefix+(i+1)),Array(499).fill(2));
  assert.deepEqual(await rank(),{status:'EXACT',rank:500,score:1});
  await score([prefix+'500'],[2]);
  assert.deepEqual(await rank(),{status:'OVER_LIMIT',rank:null,score:null});
  console.log('PASS: actual PostgreSQL ranks 500 and 501; synthetic data rolled back on exit.');
} finally {try{await db.query('ROLLBACK');}finally{await db.end();}}
