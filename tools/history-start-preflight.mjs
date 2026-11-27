// Read-only startup guards for the existing 18149 project. This module never
// starts, stops, creates, migrates or changes a container/database.
import {isDeepStrictEqual} from 'node:util';
import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';

const fail=code=>{throw Object.assign(Error(code),{code});};
const project='ddlitab-2331',pgName='ddlitab-2331-pg',volumeName='ddlitab-2331-pg-data',networkName='ddlitab-2331-net';

export function validateHistoryConfig(env,instance){
 let config;try{config=buildConfig(env);}catch{fail('HISTORY_CONFIG_INVALID');}
 const db=config.poolOptions;
 if(config.mode!=='local'||config.container||config.origin!=='http://127.0.0.1:18149'||
    db.host!=='127.0.0.1'||db.port!==15439||db.user!=='ddlitab_runtime'||
    !/^ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$/.test(db.database)||
    instance?.database!==db.database||instance?.origin!==config.origin||instance?.cookieName!=='ddlihistory2331_session')
  fail('HISTORY_CONFIG_INVALID');
 return config;
}

export function validateHistoryPgMetadata({pg,network,volume,image},{allowStopped=false}={}){
 if(pg?.Name!=='/'+pgName||pg?.Config?.Labels?.project!==project||pg?.Config?.Image!=='postgres:18.6-alpine'||
    !image?.Id||pg?.Image!==image.Id||network?.Name!==networkName||network?.Labels?.project!==project||
    volume?.Name!==volumeName||volume?.Labels?.project!==project)fail('HISTORY_PG_RESOURCE_MISMATCH');
 if(!isDeepStrictEqual(pg?.HostConfig?.PortBindings,{'5432/tcp':[{HostIp:'127.0.0.1',HostPort:'15439'}]}))
  fail('HISTORY_PG_PORT_MISMATCH');
 const mounts=pg.Mounts||[];
 if(mounts.length!==1||mounts[0].Type!=='volume'||mounts[0].Name!==volumeName||
    mounts[0].Destination!=='/var/lib/postgresql'||mounts[0].RW!==true)fail('HISTORY_PG_VOLUME_MISMATCH');
 const attached=pg?.NetworkSettings?.Networks?.[networkName];
 if(!attached||attached.NetworkID!==network.Id||!attached.Aliases?.includes('ddlitab-db'))fail('HISTORY_PG_NETWORK_MISMATCH');
 const state=pg?.State||{};
 const running=state.Status==='running'&&state.Running&&!state.Paused&&!state.Restarting&&!state.Dead;
 const stopped=state.Status==='exited'&&!state.Running&&!state.Paused&&!state.Restarting&&!state.Dead;
 if(!running&&!(allowStopped&&stopped))fail('HISTORY_PG_NOT_RUNNING');
 return {container:pgName,volume:volumeName,network:networkName,publishedHost:'127.0.0.1',publishedPort:15439,
  state:running?'running':'exited'};
}

const transient=error=>['ECONNREFUSED','ECONNRESET','ETIMEDOUT','EHOSTUNREACH','57P01','57P02','57P03','53300'].includes(error?.code)||
 /^(?:Connection terminated due to connection timeout|timeout expired)$/i.test(String(error?.message||''));

// Every query runs inside a READ ONLY transaction. Do not emit pool options,
// account data, connection strings, SQL errors or credentials to callers.
export async function waitForHistoryDatabase({env,instance,Pool,timeoutMs=45000,intervalMs=500,
 now=Date.now,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}){
 const config=validateHistoryConfig(env,instance);
 if(typeof Pool!=='function'||!Number.isInteger(timeoutMs)||timeoutMs<1||!Number.isInteger(intervalMs)||intervalMs<1)
  fail('HISTORY_PREFLIGHT_ARGUMENT_INVALID');
 const deadline=now()+timeoutMs;let attempts=0;
 const checkDeadline=()=>{if(now()>=deadline)fail('HISTORY_PG_READY_TIMEOUT');};
 for(;;){
  attempts++;
  const remaining=Math.max(1,deadline-now());
  const pool=new Pool({...config.poolOptions,max:1,connectionTimeoutMillis:Math.min(2000,remaining),
   statement_timeout:Math.min(5000,remaining),query_timeout:Math.min(6000,remaining+500)});
  let client,began=false,problem,result;
  try{
   client=await pool.connect();checkDeadline();await client.query('BEGIN READ ONLY');began=true;checkDeadline();
   const version=Number((await client.query('SHOW server_version_num')).rows[0]?.server_version_num);checkDeadline();
   if(!Number.isInteger(version)||Math.floor(version/10000)!==18)fail('HISTORY_PG18_REQUIRED');
   const schema=(await client.query('SELECT version FROM aitab_lite.schema_version')).rows;checkDeadline();
   if(schema.length!==1||schema[0].version!==2)fail('HISTORY_SCHEMA_NOT_READY');
   for(const sql of [
    'SELECT owner_id,enabled,cursor,legacy_snapshot FROM aitab_lite.notes_state LIMIT 0',
    'SELECT owner_id,note_id,cursor,document FROM aitab_lite.notes_v2 LIMIT 0',
    'SELECT owner_id,device_id,note_id,client_seq,request_hash,action,result FROM aitab_lite.notes_receipts LIMIT 0',
    'SELECT owner_id,id,ordinal,label,reason,created_at,snapshot FROM aitab_lite.history_snapshots LIMIT 0',
    'SELECT owner_id,request_id,request_hash,action,result,created_at FROM aitab_lite.history_receipts LIMIT 0',
    'SELECT registration_open,default_desktop,revision FROM aitab_lite.site_settings LIMIT 0',
   ]){await client.query(sql);checkDeadline();}
   await client.query('ROLLBACK');began=false;checkDeadline();
   result={readOnly:true,postgresVersionNumber:version,schemaVersion:2,requiredColumnsPresent:true,attempts};
  }catch(error){problem=error;}
  finally{
   if(began&&client)try{await client.query('ROLLBACK');}catch{}
   if(client)client.release();
   try{await pool.end();}catch{if(!problem)problem=Object.assign(Error('HISTORY_PG_CLOSE_FAILED'),{code:'HISTORY_PG_CLOSE_FAILED'});}
  }
  if(!problem)return result;
  if(String(problem.code||'').startsWith('HISTORY_'))throw problem;
  if(['42P01','42703','3F000'].includes(problem.code))fail('HISTORY_SCHEMA_NOT_READY');
  if(!transient(problem))fail('HISTORY_PG_QUERY_FAILED');
  if(now()>=deadline)fail('HISTORY_PG_READY_TIMEOUT');
  await sleep(Math.min(intervalMs,Math.max(1,deadline-now())));
 }
}
