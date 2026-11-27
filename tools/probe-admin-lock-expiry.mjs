// Real PG lock reproduction in a new, retained fixture database only.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash,randomBytes} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {createAdmin} from '../source/webos/ddli-lite/src/admin.mjs';
import {sessionHash} from '../source/webos/ddli-lite/src/documents.mjs';
const phase=process.argv[2];assert.ok(['before','after'].includes(phase));
const root=new URL('../',import.meta.url),owner=JSON.parse(await readFile(new URL('runtime/local2331/owner.json',root),'utf8'));
assert.equal(owner.container,'ddlitab-2331-pg');assert.equal(owner.volume,'ddlitab-2331-pg-data');
function docker(args){const r=spawnSync('docker',args,{encoding:'utf8',windowsHide:true,timeout:30000});if(r.status!==0)throw Error('Docker command failed: '+args[0]);return r.stdout;}
const pg=JSON.parse(docker(['inspect',owner.container]))[0];
assert.equal(pg.Config.Labels.project,'ddlitab-2331');assert.equal(pg.State.Running,true);
assert.ok(pg.Mounts.some(m=>m.Name===owner.volume));
assert.deepEqual(pg.HostConfig.PortBindings['5432/tcp'],[{HostIp:'127.0.0.1',HostPort:'15439'}]);
const protectedNames=['ddlitab-2331-web','ddlitab-history2331-web','ddlitab-2331-pg','ddlitab-2331-backup','ddlitab-history2331-backup'];
function fingerprints(){return Object.fromEntries(protectedNames.map(name=>{const c=JSON.parse(docker(['inspect',name]))[0];return [name,{id:c.Id,started:c.State.StartedAt,running:c.State.Running}];}));}
const protectedBefore=fingerprints();
const database='ddli_lite_adminexpiry_'+Date.now()+'_'+randomBytes(3).toString('hex');
assert.match(database,/^ddli_lite_adminexpiry_[0-9]+_[a-f0-9]{6}$/);
docker(['exec',owner.container,'createdb','-U','postgres',database]); // No DROP, reuse, restore or --clean.
const require=createRequire(new URL('../source/webos/ddli-lite/package.json',import.meta.url)),{Pool}=require('pg');
const pool=new Pool({host:'127.0.0.1',port:15439,user:'postgres',password:owner.adminPassword,database,max:5,connectionTimeoutMillis:3000,statement_timeout:15000});
const cases=[];
try{
 await pool.query(`CREATE SCHEMA aitab_lite;
 CREATE TABLE aitab_lite.members(id text PRIMARY KEY,disabled boolean NOT NULL);
 CREATE TABLE aitab_lite.sessions(token_hash text PRIMARY KEY,member_id text NOT NULL REFERENCES aitab_lite.members(id),revoked boolean NOT NULL,expires_at timestamptz NOT NULL);
 CREATE TABLE aitab_lite.administrators(member_id text PRIMARY KEY REFERENCES aitab_lite.members(id));
 CREATE TABLE aitab_lite.site_settings(singleton boolean PRIMARY KEY,registration_open boolean NOT NULL,default_desktop jsonb,revision bigint NOT NULL);
 INSERT INTO aitab_lite.members VALUES('fixture-admin',false);
 INSERT INTO aitab_lite.administrators VALUES('fixture-admin');
 INSERT INTO aitab_lite.site_settings VALUES(true,false,null,1);`);
 for(const expireWhileWaiting of [true,false]){
  const token=randomBytes(32).toString('base64url'),digest=sessionHash(token);
  await pool.query("INSERT INTO aitab_lite.sessions VALUES($1,'fixture-admin',false,clock_timestamp()+$2::interval)",[digest,expireWhileWaiting?'5 seconds':'60 seconds']);
  const prior=Number((await pool.query('SELECT revision FROM aitab_lite.site_settings')).rows[0].revision);
  const blocker=await pool.connect(),actor=await pool.connect();let pending,rolledBack=false;
  try{
   await blocker.query('BEGIN');await blocker.query('SELECT token_hash FROM aitab_lite.sessions WHERE token_hash=$1 FOR UPDATE',[digest]);
   const blockerPid=(await blocker.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
   const actorPid=(await actor.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
   const admin=createAdmin({pool:{connect:async()=>({query:(...args)=>actor.query(...args),release(){}})}});
   pending=admin.saveSettings(token,{expectedRevision:prior,registrationOpen:false}).then(value=>({accepted:true,revision:value.revision}),error=>({accepted:false,status:error.status||0}));
   const deadline=Date.now()+3000;let lockObserved=false;
   do{
    const row=(await pool.query('SELECT wait_event_type,query,pg_blocking_pids(pid) AS blockers FROM pg_stat_activity WHERE pid=$1',[actorPid])).rows[0];
    lockObserved=row?.wait_event_type==='Lock'&&row.blockers.includes(blockerPid)&&row.query.includes('FROM aitab_lite.sessions')&&row.query.includes('FOR SHARE');
    if(lockObserved)break;await new Promise(resolve=>setTimeout(resolve,25));
   }while(Date.now()<deadline);
   assert.ok(lockObserved,'Must observe the actual authentication query waiting on the exact session lock');
   let expired=(await pool.query('SELECT expires_at<=clock_timestamp() AS expired FROM aitab_lite.sessions WHERE token_hash=$1',[digest])).rows[0].expired;
   assert.equal(expired,false,'The query must start and block before the session expires');
   if(expireWhileWaiting){
    const end=Date.now()+8000;
    while(!expired&&Date.now()<end){await new Promise(resolve=>setTimeout(resolve,50));expired=(await pool.query('SELECT expires_at<=clock_timestamp() AS expired FROM aitab_lite.sessions WHERE token_hash=$1',[digest])).rows[0].expired;}
    assert.equal(expired,true);
   }
   await blocker.query('ROLLBACK');rolledBack=true; // Unlock without changing the tuple.
   const outcome=await pending;
   const after=Number((await pool.query('SELECT revision FROM aitab_lite.site_settings')).rows[0].revision);
   cases.push({expireWhileWaiting,sessionLockObserved:lockObserved,databaseClockExpiredAtUnlock:expired,outcome,beforeRevision:prior,afterRevision:after});
  }finally{
   if(!rolledBack)await blocker.query('ROLLBACK').catch(()=>{});
   if(pending)await pending;
   blocker.release();actor.release();
  }
 }
 const containersUnchanged=JSON.stringify(protectedBefore)===JSON.stringify(fingerprints());assert.ok(containersUnchanged);
 const passed=cases[0].outcome.status===401&&cases[0].afterRevision===cases[0].beforeRevision&&cases[1].outcome.accepted&&cases[1].afterRevision===cases[1].beforeRevision+1;
 const source=await readFile(new URL('source/webos/ddli-lite/src/admin.mjs',root));
 const report={checkedAt:new Date().toISOString(),phase,database,databaseRetained:true,realPostgres:true,minimalFixtureOnly:true,sourceSha256:createHash('sha256').update(source).digest('hex'),cases,containersUnchanged,existingBusinessDatabasesNotQueried:true,passed,scope:'Direct admin service under a real session-row lock in a newly created minimal PG database; not browser or existing-account disable acceptance'};
 await writeFile(new URL(`artifacts/itab-2.3.31/admin-lock-expiry-${phase}.json`,root),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify(report,null,2));assert.ok(passed,'An expired waiting admin request must be rejected without settings mutation');
}finally{await pool.end();}
