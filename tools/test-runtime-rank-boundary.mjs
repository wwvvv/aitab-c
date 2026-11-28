// Dedicated local DB only. All synthetic members and scores are rolled back.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import {sdkScript} from '../source/workers/src/runtime/sdk.mjs';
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
    if(sql==='BEGIN')return db.query('SAVEPOINT rank_submit');
    if(sql==='COMMIT')return db.query('RELEASE SAVEPOINT rank_submit');
    if(sql==='ROLLBACK')return db.query('ROLLBACK TO SAVEPOINT rank_submit');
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
  // SDK validation must reject invalid values before sending a message, and accept every documented value.
  const listeners=new Map(),sent=[],parent={postMessage(message,targetOrigin){sent.push({message,targetOrigin});}};
  const window={parent,addEventListener(type,listener){const group=listeners.get(type)||[];group.push(listener);listeners.set(type,group);}};
  const context=vm.createContext({window,parent,TextEncoder,crypto:{randomUUID:(()=>{let id=0;return()=>`rank-${++id}`;})()},setTimeout,clearTimeout});
  vm.runInContext(sdkScript('https://web.aitab.test'),context);
  const sdk=window.aitab;
  for(const listener of listeners.get('message')||[])listener({source:parent,origin:'https://web.aitab.test',data:{aitab:1,method:'aitab.init',args:{sdkVersion:1,appId,version:'1.0.0',launchOptions:{miniToolEnv:{windowInfo:{}}},frameToken:'token',services:true}}});
  await sdk.ready;
  const mini=sdk.miniTool,initialMessages=sent.length;
  await assert.rejects(mini.getRankList({board:0}),e=>e.errCode===10001);
  await assert.rejects(mini.getMyRank({period:'hour'}),e=>e.errCode===10001);
  assert.equal(sent.length,initialMessages);
  for(const boardValue of [1,2,3,4,5]){const pending=mini.getRankList({board:boardValue,period:'all'});await Promise.resolve();const request=sent.at(-1).message;assert.equal(request.args.board,boardValue);for(const listener of listeners.get('message')||[])listener({source:parent,origin:'https://web.aitab.test',data:{aitab:1,id:request.id,ok:true,data:{data:[]}}});await pending;}
  for(const period of ['all','month','week','day']){const pending=mini.getRankList({period});await Promise.resolve();const request=sent.at(-1).message;assert.equal(request.args.period,period);for(const listener of listeners.get('message')||[])listener({source:parent,origin:'https://web.aitab.test',data:{aitab:1,id:request.id,ok:true,data:{data:[]}}});await pending;}
  // The production submit handler's nested transaction is adapted to a savepoint above.
  await read('/rank/submit',{board:4,score:10});
  const retained=(await db.query(`SELECT period,score FROM aitab_lite.rt_leaderboard_scores WHERE app_id=$1 AND board=4 AND user_id=$2 ORDER BY period`,[appId,session.owner_id])).rows;
  let insertCount=0;
  const failingRoutes=createRuntimeServices({now:()=>now,withClientImpl:(_,fn)=>fn({query:(sql,args)=>{
    if(sql==='BEGIN')return db.query('SAVEPOINT rank_failure');
    if(sql==='COMMIT')return db.query('RELEASE SAVEPOINT rank_failure');
    if(sql==='ROLLBACK')return db.query('ROLLBACK TO SAVEPOINT rank_failure');
    if(sql.startsWith('INSERT INTO aitab_lite.rt_leaderboard_scores')&&++insertCount===3)throw new Error('injected rank write failure');
    return db.query(sql,args);
  }})});
  const failing=failingRoutes.find(([,path])=>path.endsWith('/rank/submit'))[2];
  const failed=await failing({runtimeServiceClaims:claims,runtimeRateLimited:true,actorId:session.owner_id,request:new Request('http://localhost/',{method:'POST',body:JSON.stringify({mode:'published',board:4,score:20})})});
  assert.equal(failed.status,500);assert.equal(insertCount,3);
  const afterFailure=(await db.query(`SELECT period,score FROM aitab_lite.rt_leaderboard_scores WHERE app_id=$1 AND board=4 AND user_id=$2 ORDER BY period`,[appId,session.owner_id])).rows;
  assert.deepEqual(afterFailure,retained);
  // PostgreSQL itself must order equal scores by the first reached_at, and rank the true maximum first.
  await db.query(`INSERT INTO aitab_lite.members(id,nickname) SELECT $1::text||n,CASE WHEN n=3 THEN '' ELSE 'tie-'||n END FROM generate_series(1,501) n`,[prefix]);
  await score([prefix+'1',prefix+'2',prefix+'3'],[7,7,9],{requestedBoard:3});
  await db.query(`UPDATE aitab_lite.rt_leaderboard_scores SET reached_at=CASE user_id WHEN $1 THEN now()-interval '1 second' ELSE now() END WHERE app_id=$2 AND board=3 AND period='all' AND period_start=$3 AND user_id=ANY($4::text[])`,[prefix+'1',appId,periodStart,[prefix+'1',prefix+'2']]);
  const pgRankList=await read('/rank/list',{period:'all',board:3});
  const first=pgRankList.data.find(row=>row.nickname==='tie-1'),second=pgRankList.data.find(row=>row.nickname==='tie-2');
  assert.ok(first&&second);assert.equal(first.score,7);assert.equal(second.score,7);
  assert.equal(second.rank,first.rank+1);assert.ok(pgRankList.data.some(row=>row.score===9&&row.rank<first.rank&&row.nickname===null));
  const priorReads=rankListReads;
  assert.equal((await rank()).status,'NOT_PARTICIPATING');
  const beforeMidnight=beijingPeriods(Date.UTC(2026,0,4,15,59,59));
  const afterMidnight=beijingPeriods(Date.UTC(2026,0,4,16,0,0));
  const beforeMonth=beijingPeriods(Date.UTC(2026,0,31,15,59,59));
  const afterMonth=beijingPeriods(Date.UTC(2026,0,31,16,0,0));
  assert.deepEqual(beforeMidnight,{day:'2026-01-04',week:'2025-12-29',month:'2026-01-01',all:'1970-01-01'});
  assert.deepEqual(afterMidnight,{day:'2026-01-05',week:'2026-01-05',month:'2026-01-01',all:'1970-01-01'});
  assert.deepEqual(beforeMonth,{day:'2026-01-31',week:'2026-01-26',month:'2026-01-01',all:'1970-01-01'});
  assert.deepEqual(afterMonth,{day:'2026-02-01',week:'2026-01-26',month:'2026-02-01',all:'1970-01-01'});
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
  assert.equal(rankListReads-priorReads,2);
  const id='000000000000000000000001',collection=prefix+'scope';
  await db.query(`INSERT INTO aitab_lite.rt_cloud_records(app_id,user_id,id,collection,content,content_bytes)
    VALUES ($1,$2,$3,$4,'{"n":1}',7),($1,$5,$3,$4,'{"n":2}',7),($6,$2,$3,$4,'{"n":3}',7)`,
    [appId,session.owner_id,id,collection,prefix+'1',prefix+'other-app']);
  assert.deepEqual((await read('/cloud/query',{collection,ids:[id]})).items,[{id,collection,content:{n:1}}]);
  console.log('PASS: PostgreSQL rank 500/501, calendar rollover, uncached reads and cloud record scope; transaction rolled back.');
} finally {try{await db.query('ROLLBACK');}finally{await db.end();}}
