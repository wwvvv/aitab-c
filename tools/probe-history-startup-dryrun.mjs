// Real PG/config/ownership reads; simulated config write and compose only.
// Never starts, stops, rebuilds or modifies the selected containers or DB.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {prepareHistoryStartup} from './read-history-startup.mjs';
import {launchHistoryWeb} from './history-web-launch.mjs';

const root=new URL('../',import.meta.url),state=new URL('runtime/history2331/',root);
const names=['ddlitab-2331-web','ddlitab-2331-pg','ddlitab-2331-backup','ddlitab-history2331-web','ddlitab-history2331-backup'];
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
function inspect(name){
 const r=spawnSync('docker',['inspect',name],{encoding:'utf8',windowsHide:true,timeout:10000,maxBuffer:8e6});
 assert.equal(r.status,0);return JSON.parse(r.stdout)[0];
}
const snapshot=()=>names.map(name=>{const c=inspect(name);return {name,id:c.Id,startedAt:c.State.StartedAt,running:c.State.Running};});
let step='initial',report={checkedAt:new Date().toISOString(),passed:false};
try{
 assert.equal(process.argv.length,2);
 const before=snapshot(),configFile=new URL('container.json',state),configBefore=digest(await readFile(configFile));
 const env=JSON.parse(await readFile(new URL('config.json',state),'utf8'));
 const events=[];let preflight,containerConfigValidated=false;
 step='read-only-preflight-and-simulated-launch';
 const result=await launchHistoryWeb({env,
  async preflight(args){events.push('preflight');preflight=await prepareHistoryStartup({...args,allowStart:false});},
  async inspectExisting(){events.push('inspect');return inspect('ddlitab-history2331-web');},
  async writeConfig(value){
   events.push('simulated-write');const url=new URL(value.DDLI_LITE_DATABASE_URL);
   assert.equal(url.hostname,'ddlitab-db');assert.equal(url.port,'5432');
   assert.equal(value.DDLI_LITE_CONTAINER,'history');assert.match(url.pathname,/^\/ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$/);
   containerConfigValidated=true;
  },
  async compose(){events.push('simulated-compose');return 'simulated';},
 });
 assert.equal(result,'simulated');assert.deepEqual(events,['inspect','preflight','simulated-write','simulated-compose']);
 step='verify-unchanged';
 assert.deepEqual(snapshot(),before);assert.equal(digest(await readFile(configFile)),configBefore);
 assert.equal(preflight.database.readOnly,true);assert.equal(preflight.database.requiredColumnsPresent,true);
 assert.equal(preflight.sharedPgStartRequested,false);
 Object.assign(report,{passed:true,origin:preflight.origin,actualReadOnlyPgPreflight:true,
  productionPreparationExecuted:true,pgStartExplicitlyForbidden:true,realWebOwnershipInspected:true,containerConfigValidatedInMemory:containerConfigValidated,
  actualConfigWritten:false,actualComposeExecuted:false,containersStartedOrStopped:false,
  protectedContainerMetadataUnchanged:true,existingContainerConfigUnchanged:true,
  postgresVersionNumber:preflight.database.postgresVersionNumber,schemaVersion:preflight.database.schemaVersion,
  scope:'Dry run of launcher ordering only; no actual startup, build, browser test or Docker Desktop cold boot.'});
}catch(error){report.failure={step,kind:String(error?.code||'').startsWith('HISTORY_')?error.code:error?.name||'Error'};process.exitCode=1;}
report.finishedAt=new Date().toISOString();
await writeFile(new URL('artifacts/itab-2.3.31/history-startup-dryrun.json',root),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({passed:report.passed,actualReadOnlyPgPreflight:!!report.actualReadOnlyPgPreflight,
 actualComposeExecuted:false,protectedContainersUnchanged:!!report.protectedContainerMetadataUnchanged}));
