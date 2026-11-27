// inspectHistoryStartup is read-only. prepareHistoryStartup may start only the
// verified project PG when stopped, then performs the same read-only DB checks.
import {spawnSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {validateHistoryConfig,validateHistoryPgMetadata,waitForHistoryDatabase} from './history-start-preflight.mjs';
import {ensureCheckedPgRunning} from './history-pg-ensure.mjs';

const root=new URL('../',import.meta.url),state=new URL('runtime/history2331/',root);
const require=createRequire(new URL('source/webos/ddli-lite/package.json',root)),{Pool}=require('pg');
function inspect(args){
 const result=spawnSync('docker',args,{encoding:'utf8',windowsHide:true,timeout:10000,maxBuffer:8e6});
 if(result.status!==0)throw Object.assign(Error('HISTORY_DOCKER_INSPECT_FAILED'),{code:'HISTORY_DOCKER_INSPECT_FAILED'});
 try{const value=JSON.parse(result.stdout);if(!Array.isArray(value)||value.length!==1)throw Error();return value[0];}
 catch{throw Object.assign(Error('HISTORY_DOCKER_INSPECT_FAILED'),{code:'HISTORY_DOCKER_INSPECT_FAILED'});}
}
async function context(env){
 const actualEnv=env||JSON.parse(await readFile(new URL('config.json',state),'utf8'));
 const instance=JSON.parse(await readFile(new URL('instance.json',state),'utf8'));
 validateHistoryConfig(actualEnv,instance);
 return {actualEnv,instance};
}
function resources(){
 // docker inspect output contains environment variables: keep the objects only
 // in memory and return a small allowlist of non-secret fields.
 const pg=inspect(['inspect','ddlitab-2331-pg']),network=inspect(['network','inspect','ddlitab-2331-net']),
  volume=inspect(['volume','inspect','ddlitab-2331-pg-data']),image=inspect(['image','inspect','postgres:18.6-alpine']);
 return {pg,network,volume,image};
}
export async function inspectHistoryStartup({env}={}){
 const {actualEnv,instance}=await context(env);
 const {pg,network,volume,image}=resources();
 const resource=validateHistoryPgMetadata({pg,network,volume,image});
 const database=await waitForHistoryDatabase({env:actualEnv,instance,Pool});
 return {origin:instance.origin,resource,database,onlyReadOnlyChecks:true};
}
export async function prepareHistoryStartup({env,allowStart=true}={}){
 if(typeof allowStart!=='boolean')throw Object.assign(Error('HISTORY_ARGUMENT_INVALID'),{code:'HISTORY_ARGUMENT_INVALID'});
 const {actualEnv,instance}=await context(env);
 const result=await ensureCheckedPgRunning({
  inspectResources:async()=>resources(),validateResources:validateHistoryPgMetadata,
  async startById(id){
   if(!/^[a-f0-9]{64}$/.test(id))throw Object.assign(Error('HISTORY_PG_ID_INVALID'),{code:'HISTORY_PG_ID_INVALID'});
   if(!allowStart)throw Object.assign(Error('HISTORY_DRYRUN_START_FORBIDDEN'),{code:'HISTORY_DRYRUN_START_FORBIDDEN'});
   const value=spawnSync('docker',['start',id],{encoding:'utf8',windowsHide:true,timeout:45000,maxBuffer:2e6});
   if(value.status!==0)throw Object.assign(Error('HISTORY_PG_START_FAILED'),{code:'HISTORY_PG_START_FAILED'});
  },
  waitReady:()=>waitForHistoryDatabase({env:actualEnv,instance,Pool}),
 });
 return {origin:instance.origin,...result};
}
