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
  let now=Date.UTC(2026,0,4,15,59,59),rankListReads=0;
  const routes=createRuntimeServices({now:()=>now,withClientImpl:(_,fn)=>fn({query:(sql,args)=>{
    if(sql.includes('row_number() OVER'))rankListReads++;
    return db.query(sql,args);
  }})});
  const read=async(suffix,params={})=>{
    const handler=routes.find(([,path])=>path.endsWith(suffix))[2];
    const response=await handler({runtimeServiceClaims:claims,runtimeRateLimited:true,actorId:session.owner_id,request:new Request('http://localhost/',{method:'POST',body:JSON.stringify({mode:'published',...params})})});
    assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');return (await response.json()).data.data;
  };
  const board=5;
  const periodStart=beijingPeriods(Date.now()).all;
  const prefix='qa-rank-'+randomUUID()+'-';
  const rank=(period='all',requestedBoard=board)=>read('/rank/me',{period,board:requestedBoard});
  const score=(users,values,{period='all',start=periodStart,requestedBoard=board}={})=>db.query(`INSERT INTO aitab_lite.rt_leaderboard_scores(app_id,board,period,period_start,user_id,score) SELECT $1,$2,$3,$4,u,score FROM unnest($5::text[],$6::float8[]) AS t(u,score)`,[appId,requestedBoard,period,start,users,values]);
  assert.equal((await rank()).status,'NOT_PARTICIPATING');
  const beforeMidnight=beijingPeriods(Date.UTC(2026,0,4,15,59,59));
  const afterMidnight=beijingPeriods(Date.UTC(2026,0,4,16,0,0));
  const beforeMonth=beijingPeriods(Date.UTC(2026,0,31,15,59,59));
  const afterMonth=beijingPeriods(Date.UTC(2026,0,31,16,0,0));
  assert.deepEqual(beforeMidnight,{day:'2026-01-04',week:'2025-12-29',month:'2026-01-01',all:'1970-01-01'});
  assert.deepEqual(afterMidnight,{day:'2026-01-05',week:'2026-01-05',month:'2026-01-01',all:'1970-01-01'});
  assert.deepEqual(beforeMonth,{day:'2026-01-31',week:'2026-01-26',month:'2026-01-01',all:'1970-01-01'});
  assert.deepEqual(afterMonth,{day:'2026-02-01',week:'2026-01-26',month:'2026-02-01',all:'1970-01-01'});
  await db.query(`INSERT INTO aitab_lite.members(id) SELECT $1::text||n FROM generate_series(1,501) n`,[prefix]);
  await score([session.owner_id],[1]);
  await score(Array.from({length:499},(_,i)=>prefix+(i+1)),Array(499).fill(2));
  assert.deepEqual(await rank(),{status:'EXACT',rank:500,score:1});
  await score([prefix+'500'],[2]);
  assert.deepEqual(await rank(),{status:'OVER_LIMIT',rank:null,score:null});
  // Observe the actual consumer on each side of Beijing midnight, using UTC instants.
  for(const [period,start,next] of [['day',beforeMidnight.day,Date.UTC(2026,0,4,16)],['week',beforeMidnight.week,Date.UTC(2026,0,4,16)],['month',beforeMonth.month,Date.UTC(2026,0,31,16)]]){
    now=next-1000;
    await score([session.owner_id],[9],{period,start});
    assert.deepEqual(await rank(period),{status:'EXACT',rank:1,score:9});
    now=next;
    assert.deepEqual(await rank(period),{status:'NO_SCORE',rank:null,score:null});
    assert.equal((await rank()).status,'OVER_LIMIT');
  }
  for(let i=0;i<2;i++)assert.equal((await read('/rank/list',{period:'all',board})).data.length,100);
  assert.equal(rankListReads,2);
  const id='000000000000000000000001',collection=prefix+'scope';
  await db.query(`INSERT INTO aitab_lite.rt_cloud_records(app_id,user_id,id,collection,content,content_bytes)
    VALUES ($1,$2,$3,$4,'{"n":1}',7),($1,$5,$3,$4,'{"n":2}',7),($6,$2,$3,$4,'{"n":3}',7)`,
    [appId,session.owner_id,id,collection,prefix+'1',prefix+'other-app']);
  assert.deepEqual((await read('/cloud/query',{collection,ids:[id]})).items,[{id,collection,content:{n:1}}]);
  console.log('PASS: PostgreSQL rank 500/501, calendar rollover, uncached reads and cloud record scope; transaction rolled back.');
} finally {try{await db.query('ROLLBACK');}finally{await db.end();}}
