import test from 'node:test';
import assert from 'node:assert/strict';
import {validateHistoryConfig,validateHistoryPgMetadata,waitForHistoryDatabase} from '../../../../tools/history-start-preflight.mjs';
import {testPgPasswordUrl} from './test-pg-credentials.mjs';

const database='ddli_lite_historyui_1793530000000_abcdef';
const env=()=>({DDLI_LITE_MODE:'local',DDLI_LITE_ORIGIN:'http://127.0.0.1:18149',
 DDLI_LITE_DATABASE_URL:`postgresql://ddlitab_runtime:${testPgPasswordUrl}@127.0.0.1:15439/${database}`,
 DDLI_LITE_CSRF_SECRET:'x'.repeat(32)});
const instance=()=>({database,origin:'http://127.0.0.1:18149',cookieName:'ddlihistory2331_session'});
const metadata=()=>({
 pg:{Name:'/ddlitab-2331-pg',Image:'sha256:projectpg',Config:{Image:'postgres:18.6-alpine',Labels:{project:'ddlitab-2331'}},
  State:{Status:'running',Running:true,Paused:false,Restarting:false},
  HostConfig:{PortBindings:{'5432/tcp':[{HostIp:'127.0.0.1',HostPort:'15439'}]}},
  Mounts:[{Type:'volume',Name:'ddlitab-2331-pg-data',Destination:'/var/lib/postgresql',RW:true}],
  NetworkSettings:{Networks:{'ddlitab-2331-net':{NetworkID:'network-id',Aliases:['ddlitab-db']}}}},
 network:{Name:'ddlitab-2331-net',Id:'network-id',Labels:{project:'ddlitab-2331'}},
 volume:{Name:'ddlitab-2331-pg-data',Labels:{project:'ddlitab-2331'}},image:{Id:'sha256:projectpg'},
});

function fakePool({connectErrors=[],version='180006',schema=2,queryError,onQuery}={}){
 const state={attempts:0,ended:0,released:0,queries:[],options:[]};
 class Pool{
  constructor(options){state.options.push(options);}
  async connect(){
   const index=state.attempts++;
   if(connectErrors[index])throw Object.assign(Error('synthetic private detail'),{code:connectErrors[index]});
   return {async query(sql){
    state.queries.push(sql);onQuery?.(sql);
    if(queryError&&sql.includes(queryError.match))throw Object.assign(Error('synthetic private detail'),{code:queryError.code});
    if(sql==='SHOW server_version_num')return {rows:[{server_version_num:version}]};
    if(sql==='SELECT version FROM aitab_lite.schema_version')return {rows:[{version:schema}]};
    return {rows:[]};
   },release(){state.released++;}};
  }
  async end(){state.ended++;}
 }
 return {Pool,state};
}
const wait=(Pool,extra={})=>waitForHistoryDatabase({env:env(),instance:instance(),Pool,...extra});

test('startup accepts only the expected local history config and account',()=>{
 const result=validateHistoryConfig(env(),instance());assert.equal(result.poolOptions.database,database);
 for(const mutate of [
  (e,i)=>{e.DDLI_LITE_ORIGIN='http://127.0.0.1:18148';},
  (e,i)=>{e.DDLI_LITE_DATABASE_URL=e.DDLI_LITE_DATABASE_URL.replace(':15439/',':15440/');},
  (e,i)=>{e.DDLI_LITE_DATABASE_URL=e.DDLI_LITE_DATABASE_URL.replace('ddlitab_runtime','postgres');},
  (e,i)=>{i.database='ddli_lite_historyui_1_123456';},
  (e,i)=>{i.cookieName='different';},
 ]){const e=env(),i=instance();mutate(e,i);assert.throws(()=>validateHistoryConfig(e,i),{code:'HISTORY_CONFIG_INVALID'});}
});

test('startup checks the exact project PG, loopback binding, volume and network',()=>{
 assert.equal(validateHistoryPgMetadata(metadata()).publishedPort,15439);
 const cases=[
  [x=>x.pg.Config.Labels.project='foreign','HISTORY_PG_RESOURCE_MISMATCH'],
  [x=>x.image.Id='different','HISTORY_PG_RESOURCE_MISMATCH'],
  [x=>x.volume.Labels.project='foreign','HISTORY_PG_RESOURCE_MISMATCH'],
  [x=>x.pg.HostConfig.PortBindings['5432/tcp'][0].HostIp='0.0.0.0','HISTORY_PG_PORT_MISMATCH'],
  [x=>x.pg.Mounts[0].Name='other','HISTORY_PG_VOLUME_MISMATCH'],
  [x=>x.pg.NetworkSettings.Networks['ddlitab-2331-net'].NetworkID='other','HISTORY_PG_NETWORK_MISMATCH'],
  [x=>x.pg.NetworkSettings.Networks['ddlitab-2331-net'].Aliases=[],'HISTORY_PG_NETWORK_MISMATCH'],
  [x=>{x.pg.State.Status='exited';x.pg.State.Running=false;},'HISTORY_PG_NOT_RUNNING'],
  [x=>{x.pg.State.Paused=true;},'HISTORY_PG_NOT_RUNNING'],
 ];
 for(const [mutate,code] of cases){const value=metadata();mutate(value);assert.throws(()=>validateHistoryPgMetadata(value),{code});}
});

test('only the launcher may accept a verified stopped PG before requesting its start',()=>{
 const value=metadata();value.pg.State.Status='exited';value.pg.State.Running=false;
 assert.throws(()=>validateHistoryPgMetadata(value),{code:'HISTORY_PG_NOT_RUNNING'});
 assert.equal(validateHistoryPgMetadata(value,{allowStopped:true}).state,'exited');
 const foreign=structuredClone(value);foreign.pg.Mounts[0].Name='not-the-project-volume';
 assert.throws(()=>validateHistoryPgMetadata(foreign,{allowStopped:true}),{code:'HISTORY_PG_VOLUME_MISMATCH'});
 for(const status of ['created','paused','restarting','dead','removing']){
  value.pg.State.Status=status;assert.throws(()=>validateHistoryPgMetadata(value,{allowStopped:true}),{code:'HISTORY_PG_NOT_RUNNING'});
 }
});

test('readiness verifies PG18 and actual history/V2 columns in a read-only transaction',async()=>{
 const f=fakePool();const result=await wait(f.Pool);
 assert.deepEqual(result,{readOnly:true,postgresVersionNumber:180006,schemaVersion:2,requiredColumnsPresent:true,attempts:1});
 assert.equal(f.state.queries[0],'BEGIN READ ONLY');assert.equal(f.state.queries.at(-1),'ROLLBACK');
 assert.equal(f.state.queries.filter(sql=>sql.includes(' LIMIT 0')).length,6);
 assert.equal(f.state.released,1);assert.equal(f.state.ended,1);assert.equal(f.state.options[0].max,1);
 assert.ok(f.state.queries.every(sql=>!/^\s*(?:INSERT|UPDATE|DELETE|ALTER|CREATE|DROP)\b/i.test(sql)));
});

test('readiness retries a transient refusal, closes each pool, then succeeds',async()=>{
 const f=fakePool({connectErrors:['ECONNREFUSED']}),clock={value:0};
 const result=await wait(f.Pool,{timeoutMs:500,intervalMs:100,now:()=>clock.value,sleep:async ms=>{clock.value+=ms;}});
 assert.equal(result.attempts,2);assert.equal(f.state.attempts,2);assert.equal(f.state.ended,2);assert.equal(f.state.released,1);
});

test('readiness times out rather than recreating anything or retrying forever',async()=>{
 const f=fakePool({connectErrors:['57P03','57P03','57P03','57P03']}),clock={value:0};
 await assert.rejects(wait(f.Pool,{timeoutMs:200,intervalMs:100,now:()=>clock.value,sleep:async ms=>{clock.value+=ms;}}),{code:'HISTORY_PG_READY_TIMEOUT'});
 assert.equal(f.state.attempts,3);assert.equal(f.state.ended,3);assert.equal(f.state.released,0);
});

test('a PG response received after the overall deadline is not reported as ready',async()=>{
 const clock={value:0},f=fakePool({onQuery:sql=>{if(sql==='SHOW server_version_num')clock.value=300;}});
 await assert.rejects(wait(f.Pool,{timeoutMs:200,now:()=>clock.value,sleep:async ms=>{clock.value+=ms;}}),{code:'HISTORY_PG_READY_TIMEOUT'});
 assert.equal(f.state.queries.at(-1),'ROLLBACK');assert.equal(f.state.released,1);assert.equal(f.state.ended,1);
});

test('wrong credentials, version and schema fail closed without exposing DB errors',async()=>{
 const denied=fakePool({connectErrors:['28P01']});
 await assert.rejects(wait(denied.Pool),error=>error.code==='HISTORY_PG_QUERY_FAILED'&&!error.message.includes('private'));
 assert.equal(denied.state.attempts,1);assert.equal(denied.state.ended,1);
 for(const [options,code] of [[{version:'170000'},'HISTORY_PG18_REQUIRED'],[{schema:1},'HISTORY_SCHEMA_NOT_READY'],
  [{queryError:{match:'history_receipts',code:'42703'}},'HISTORY_SCHEMA_NOT_READY']]){
  const f=fakePool(options);await assert.rejects(wait(f.Pool),{code});
  assert.equal(f.state.queries.at(-1),'ROLLBACK');assert.equal(f.state.released,1);assert.equal(f.state.ended,1);
 }
});
