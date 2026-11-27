// Fresh disposable-fixture stack only. Never adopts, stops or modifies the
// selected 18148/18149 containers, their network, volumes or databases.
// No container ports are published; the HTTP client executes inside the new web container.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash,randomBytes} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';
import {ensureCheckedPgRunning} from './history-pg-ensure.mjs';

const root=new URL('../',import.meta.url);
const args=process.argv.slice(2);assert.ok(args.length===0||args.length===1&&['--admin','--fixed-admin','--reset','--ensure-pg'].includes(args[0]));
const fixedAdmin=args[0]==='--fixed-admin',adminProbe=['--admin','--fixed-admin'].includes(args[0]),resetProbe=args[0]==='--reset',ensureProbe=args[0]==='--ensure-pg';
const reportPrefix=ensureProbe?'isolated-pg-autostart':resetProbe?'isolated-desktop-reset':fixedAdmin?'isolated-admin-fixed':adminProbe?'isolated-admin':'isolated-coldprobe';
const appImageName=fixedAdmin?'ddlitab-template-guard-probe:local':'ddlitab-history2331-web:local';
const run=Date.now()+'_'+randomBytes(3).toString('hex');
const resourceRun=run.replace('_','-'), prefix='ddlitab-coldprobe-'+resourceRun;
const names={network:prefix+'-net',volume:prefix+'-pg-data',pg:prefix+'-pg',web:prefix+'-web'};
const database='ddli_lite_historyui_'+run;
const state=new URL('runtime/coldprobe/'+run+'/',root);
const evidence=new URL('artifacts/itab-2.3.31/',root);
const protectedNames=['ddlitab-2331-web','ddlitab-2331-pg','ddlitab-2331-backup',
  'ddlitab-history2331-web','ddlitab-history2331-backup'];
const tables=['administrators','documents','history_receipts','history_snapshots','login_buckets','members',
  'notes_receipts','notes_state','notes_v2','schema_version','sessions','site_settings'];
const label='ddlitab.coldprobe.run';
let step='preflight', failure, protectedBefore, resourcesCreated=false, cleanupOk=true;
let pgImage,webImage,prepared,report={checkedAt:new Date().toISOString(),run,database,
  resources:names,passed:false,wholeGoalComplete:false,releaseAllowed:false};

function invoke(args,options={}){
  const result=spawnSync('docker',args,{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:16e6,...options});
  if(result.status!==0)throw Error('DOCKER_'+args[0]+'_FAILED');
  return result.stdout.trim();
}
function exists(kind,name){return spawnSync('docker',[...(kind==='container'?['container']: [kind]),'inspect',name],
  {stdio:'ignore',windowsHide:true,timeout:10000}).status===0;}
function inspect(name){return JSON.parse(invoke(['inspect',name]))[0];}
function safeSnapshot(){return protectedNames.map(name=>{
  const c=inspect(name);assert.equal(c.State.Running,true);
  assert.equal(c.Config.Labels.project,name.startsWith('ddlitab-history')?'ddlitab-history2331':'ddlitab-2331');
  return {name,id:c.Id,startedAt:c.State.StartedAt,running:c.State.Running,image:c.Image};
});}
function guardVolumeAndNetwork(){
  const vol=JSON.parse(invoke(['volume','inspect',names.volume]))[0];
  assert.equal(vol.Name,names.volume);assert.equal(vol.Labels?.project,'ddlitab-coldprobe');assert.equal(vol.Labels?.[label],run);
  const net=JSON.parse(invoke(['network','inspect',names.network]))[0];
  assert.equal(net.Name,names.network);assert.equal(net.Internal,true);assert.equal(net.Labels?.project,'ddlitab-coldprobe');assert.equal(net.Labels?.[label],run);
}
function guardContainer(kind){
  guardVolumeAndNetwork();const c=inspect(names[kind]);
  assert.equal(c.Name,'/'+names[kind]);assert.equal(c.Config.Labels?.project,'ddlitab-coldprobe');assert.equal(c.Config.Labels?.[label],run);
  assert.equal(c.Image,kind==='pg'?pgImage:webImage);
  assert.deepEqual(Object.keys(c.NetworkSettings.Networks),[names.network]);
  assert.equal(Object.keys(c.HostConfig.PortBindings||{}).length,0);
  if(kind==='pg'){
    assert.deepEqual(c.Mounts.filter(m=>m.Type==='volume').map(m=>m.Name),[names.volume]);
    assert.ok(c.NetworkSettings.Networks[names.network].Aliases.includes('ddlitab-db'));
  } else assert.equal(c.Mounts.filter(m=>m.Type==='volume').length,0);
  return {id:c.Id,startedAt:c.State.StartedAt,running:c.State.Running};
}
async function waitFor(args){
  for(let i=0;i<90;i++){
    if(spawnSync('docker',args,{stdio:'ignore',windowsHide:true,timeout:5000}).status===0)return;
    await new Promise(resolve=>setTimeout(resolve,500));
  }
  throw Error('READINESS_TIMEOUT');
}
function sql(command){
  guardContainer('pg');
  return invoke(['exec','-i','-u','postgres',names.pg,'psql','-X','-q','-v','ON_ERROR_STOP=1','-U','postgres','-d',database],{input:command});
}
function summary(){
  guardContainer('pg');const result={};
  for(const table of tables){
    const rows=invoke(['exec','-u','postgres',names.pg,'psql','-X','-q','-A','-t','-v','ON_ERROR_STOP=1',
      '-U','postgres','-d',database,'-c',`SELECT row_to_json(t)::text FROM aitab_lite.${table} t ORDER BY row_to_json(t)::text`]);
    result[table]={count:rows?rows.split(/\r?\n/).length:0,sha256:createHash('sha256').update(rows).digest('hex')};
  }
  return result;
}
function http(input,code){
  guardContainer('web');
  const result=spawnSync('docker',['exec','-i',names.web,'node','--input-type=module','-e',code],{
    encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:4e6,input:JSON.stringify(input)});
  if(result.status!==0){
    const safe=(result.stderr||'').match(/COLDPROBE_HTTP_FAILED:[a-z-]+/i)?.[0];
    throw Error(safe||'COLDPROBE_HTTP_FAILED');
  }
  return JSON.parse(result.stdout);
}
function bind(source,target){return `type=bind,source=${fileURLToPath(source)},target=${target},readonly`;}

try{
  assert.match(run,/^[0-9]+_[a-f0-9]{6}$/);assert.match(database,/^ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$/);
  protectedBefore=safeSnapshot();
  pgImage=invoke(['image','inspect','--format','{{.Id}}','postgres:18.6-alpine']);
  const liveImage=invoke(['image','inspect','--format','{{.Id}}','ddlitab-history2331-web:local']);
  assert.equal(inspect('ddlitab-history2331-web').Image,liveImage,'Base must match running 18149 image');
  webImage=invoke(['image','inspect','--format','{{.Id}}',appImageName]);
  if(fixedAdmin){
    const base=JSON.parse(invoke(['image','inspect',liveImage]))[0],candidate=JSON.parse(invoke(['image','inspect',webImage]))[0];
    assert.ok(candidate.RootFS.Layers.length>base.RootFS.Layers.length);
    assert.deepEqual(candidate.RootFS.Layers.slice(0,base.RootFS.Layers.length),base.RootFS.Layers);
  }else assert.equal(webImage,liveImage);
  for(const [kind,name] of [['network',names.network],['volume',names.volume],['container',names.pg],['container',names.web]])
    assert.equal(exists(kind,name),false,'Refusing to adopt an existing resource');

  step='private-config';
  await mkdir(new URL('runtime/coldprobe/',root),{recursive:true});await mkdir(state);
  const pgPassword=randomBytes(32).toString('hex'),runtimePassword=randomBytes(32).toString('hex');
  const fixturePassword=randomBytes(24).toString('base64url');
  const config={DDLI_LITE_MODE:'local',DDLI_LITE_CONTAINER:'history',DDLI_LITE_ORIGIN:'http://127.0.0.1:18149',
    DDLI_LITE_DATABASE_URL:`postgresql://ddlitab_coldprobe_runtime:${runtimePassword}@ddlitab-db:5432/${database}`,
    DDLI_LITE_CSRF_SECRET:randomBytes(32).toString('hex')};
  buildConfig(config);
  await writeFile(new URL('container.json',state),JSON.stringify(config,null,2),{flag:'wx',mode:0o600});
  const require=createRequire(new URL('source/webos/ddli-lite/package.json',root)),bcrypt=require('bcryptjs');
  const fixtureHash=await bcrypt.hash(fixturePassword,12);
  const helper=await readFile(new URL('tools/coldprobe-http.mjs',root),'utf8');
  const adminHelper=adminProbe?await readFile(new URL('tools/coldprobe-admin-http.mjs',root),'utf8'):null;
  const resetHelper=resetProbe?await readFile(new URL('tools/coldprobe-reset-http.mjs',root),'utf8'):null;

  step='create-isolated-resources';
  invoke(['network','create','--internal','--label','project=ddlitab-coldprobe','--label',label+'='+run,names.network]);
  invoke(['volume','create','--label','project=ddlitab-coldprobe','--label',label+'='+run,names.volume]);
  resourcesCreated=true;guardVolumeAndNetwork();
  invoke(['run','-d','--name',names.pg,'--label','project=ddlitab-coldprobe','--label',label+'='+run,
    '--pull','never','--network',names.network,'--network-alias','ddlitab-db','-e','POSTGRES_PASSWORD',
    '-e','POSTGRES_DB='+database,'--mount',`type=volume,source=${names.volume},target=/var/lib/postgresql`,
    'postgres:18.6-alpine'],{env:{...process.env,POSTGRES_PASSWORD:pgPassword}});
  guardContainer('pg');
  await waitFor(['exec',names.pg,'pg_isready','-q','-h','127.0.0.1','-U','postgres','-d',database]);
  const version=Number(sql('SHOW server_version_num;').match(/\b18\d{4}\b/)?.[0]);
  assert.ok(version>=180000&&version<190000);

  step='initialize-fresh-database';
  let migrations='';
  for(const file of ['schema.sql','migrations/003-admin.sql','migrations/004-notes-v2.sql','migrations/005-history.sql'])
    migrations+='\n'+await readFile(new URL('source/webos/ddli-lite/'+file,root),'utf8');
  assert.match(fixtureHash,/^\$2[aby]\$12\$[./A-Za-z0-9]{53}$/);
  migrations+=`\nCREATE ROLE ddlitab_coldprobe_runtime LOGIN PASSWORD '${runtimePassword}';
    GRANT USAGE ON SCHEMA aitab_lite TO ddlitab_coldprobe_runtime;
    GRANT SELECT ON ALL TABLES IN SCHEMA aitab_lite TO ddlitab_coldprobe_runtime;
    GRANT INSERT,UPDATE(disabled,password_hash) ON aitab_lite.members TO ddlitab_coldprobe_runtime;
    GRANT INSERT,UPDATE(revoked) ON aitab_lite.sessions TO ddlitab_coldprobe_runtime;
    GRANT INSERT,UPDATE,DELETE ON aitab_lite.login_buckets TO ddlitab_coldprobe_runtime;
    GRANT INSERT,UPDATE ON aitab_lite.documents,aitab_lite.notes_state,aitab_lite.notes_v2 TO ddlitab_coldprobe_runtime;
    GRANT UPDATE ON aitab_lite.site_settings TO ddlitab_coldprobe_runtime;
    GRANT INSERT ON aitab_lite.notes_receipts,aitab_lite.history_receipts TO ddlitab_coldprobe_runtime;
    GRANT INSERT,DELETE ON aitab_lite.history_snapshots TO ddlitab_coldprobe_runtime;
    INSERT INTO aitab_lite.members(id,username,password_hash,nickname)
      VALUES('coldprobe_fixture','coldprobe_fixture','${fixtureHash}','isolated fixture');`;
  if(adminProbe||resetProbe)migrations+="\nINSERT INTO aitab_lite.administrators(member_id) VALUES('coldprobe_fixture');";
  sql(migrations);

  step='start-fresh-web';
  invoke(['run','-d','--name',names.web,'--label','project=ddlitab-coldprobe','--label',label+'='+run,
    '--pull','never','--network',names.network,'--read-only','--tmpfs','/tmp:size=32m,noexec,nosuid',
    '--cap-drop','ALL','--security-opt','no-new-privileges:true',
    '--mount',bind(new URL('container.json',state),'/run/ddlitab/config.json'),
    '--mount',bind(new URL('artifacts/itab-2.3.31/original-inventory.json',root),'/run/ddlitab/original-inventory.json'),
    '--mount',bind(new URL('artifacts/admin-public/',root),'/run/ddlitab/admin'),
    appImageName]);
  guardContainer('web');
  let candidateSourceHashesMatch;
  if(fixedAdmin){
    const script="const fs=require('node:fs'),crypto=require('node:crypto');process.stdout.write(crypto.createHash('sha256').update(fs.readFileSync(process.argv[1])).digest('hex'))";
    for(const file of ['admin.mjs','template.mjs']){
      const expected=createHash('sha256').update(await readFile(new URL('source/webos/ddli-lite/src/'+file,root))).digest('hex');
      assert.equal(invoke(['exec',names.web,'node','-e',script,'/app/webos/ddli-lite/src/'+file]),expected);
    }
    candidateSourceHashesMatch=true;
  }
  const ready=['exec',names.web,'node','-e',"fetch('http://127.0.0.1:18149/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"];
  await waitFor(ready);
  step='write-fixture-via-http';
  prepared=http({phase:'prepare',username:'coldprobe_fixture',password:fixturePassword},helper);
  assert.equal(prepared.phase,'prepare');
  const beforeTables=summary(), beforePg=guardContainer('pg'), beforeWeb=guardContainer('web');

  step='stop-probe-web-and-pg';
  guardContainer('web');invoke(['stop','--time','15',names.web]);assert.equal(guardContainer('web').running,false);
  guardContainer('pg');invoke(['stop','--time','15',names.pg]);assert.equal(guardContainer('pg').running,false);
  step='start-probe-pg-and-web';
  if(ensureProbe){
    let startCommands=0;
    const sandbox={
      async inspectResources(){guardContainer('pg');return {pg:inspect(names.pg)};},
      validateResources(value,{allowStopped=false}={}){
        const checked=guardContainer('pg');assert.equal(value.pg.Id,checked.id);assert.equal(value.pg.Id,beforePg.id);
        const state=value.pg.State.Status;assert.ok(state==='running'&&checked.running||allowStopped&&state==='exited'&&!checked.running);
        return {state};
      },
      async startById(id){assert.equal(id,beforePg.id);assert.equal(guardContainer('pg').running,false);startCommands++;invoke(['start',id]);},
      async waitReady(){
        await waitFor(['exec',names.pg,'pg_isready','-q','-h','127.0.0.1','-U','postgres','-d',database]);
        const n=Number(sql('SHOW server_version_num;').match(/\b18\d{4}\b/)?.[0]);assert.ok(n>=180000&&n<190000);
        return {readOnly:true,postgresVersionNumber:n};
      },
    };
    const first=await ensureCheckedPgRunning(sandbox);assert.equal(first.sharedPgStartRequested,true);
    const startedAt=guardContainer('pg').startedAt;
    const second=await ensureCheckedPgRunning(sandbox);assert.equal(second.sharedPgStartRequested,false);
    assert.equal(guardContainer('pg').startedAt,startedAt);assert.equal(startCommands,1);
    report.ensureChecks={passed:true,stoppedPgStartedByImmutableId:true,runningPgNotRestarted:true,
      exactStartCommands:startCommands,usesSandboxSpecificResourceValidator:true,noActualProjectPgStart:true};
  }else{
    guardContainer('pg');invoke(['start',names.pg]);
    await waitFor(['exec',names.pg,'pg_isready','-q','-h','127.0.0.1','-U','postgres','-d',database]);
  }
  guardContainer('web');invoke(['start',names.web]);await waitFor(ready);
  const afterPg=guardContainer('pg'),afterWeb=guardContainer('web');
  assert.equal(afterPg.id,beforePg.id);assert.equal(afterWeb.id,beforeWeb.id);
  assert.notEqual(afterPg.startedAt,beforePg.startedAt);assert.notEqual(afterWeb.startedAt,beforeWeb.startedAt);
  step='verify-http-after-restart';
  const verified=http({phase:'verify',cookie:prepared.cookie,csrf:prepared.csrf,expected:prepared.expected},helper);
  assert.equal(verified.passed,true);const afterTables=summary();assert.deepEqual(afterTables,beforeTables);
  Object.assign(report,{passed:true,postgresVersionNumber:version,networkInternal:true,hostPublishedPorts:0,
    actual18149Image:!fixedAdmin,candidateDerivedFrom18149Image:fixedAdmin,candidateSourceHashesMatch:fixedAdmin?candidateSourceHashesMatch:null,
    fixtureOnly:true,realHttpInsideProbeWeb:true,webAndPostgresActuallyStoppedAndStarted:true,
    sameContainerIds:true,volumeReused:true,postgresRestarted:true,webRestarted:true,
    startedAt:{pgBefore:beforePg.startedAt,pgAfter:afterPg.startedAt,webBefore:beforeWeb.startedAt,webAfter:afterWeb.startedAt},
    checks:verified,tablesBefore:beforeTables,tables:afterTables,twelveTablesUnchanged:true,
    scope:'A fresh separate test stack only; no host port, no browser acceptance, no Docker Desktop daemon restart, and no restart of the shared 18149 PostgreSQL.'});
  if(adminProbe){
    step='isolated-admin-http';
    report.adminChecks=http({cookie:prepared.cookie,csrf:prepared.csrf},adminHelper);
    assert.equal(report.adminChecks.passed,true,'Isolated administrator probe found a failing guard');
  }
  if(resetProbe){
    step='isolated-desktop-reset-http';
    report.resetChecks=http({cookie:prepared.cookie,csrf:prepared.csrf},resetHelper);
    assert.equal(report.resetChecks.passed,true,'Isolated desktop reset probe failed');
  }
}catch(error){failure={step,kind:error?.message?.startsWith('COLDPROBE_HTTP_FAILED:')?error.message:error?.name||'Error'};}
finally{
  // Keep the new volume and containers for evidence, but stop only positively identified probe containers.
  if(resourcesCreated){
    for(const kind of ['web','pg'])try{
      if(exists('container',names[kind])&&guardContainer(kind).running){guardContainer(kind);invoke(['stop','--time','15',names[kind]]);}
      if(exists('container',names[kind]))assert.equal(guardContainer(kind).running,false);
    }catch{cleanupOk=false;}
  }
  try{
    const after=safeSnapshot();
    report.protectedContainersUnchanged=Boolean(protectedBefore)&&JSON.stringify(protectedBefore)===JSON.stringify(after);
    report.protectedContainersAfter=after;
  }catch{report.protectedContainersUnchanged=false;}
  report.probeContainersStopped=cleanupOk;
  if(failure||!cleanupOk||!report.protectedContainersUnchanged){
    report.passed=false;report.failure=failure||{step:'final-protection-check',kind:'ProtectionCheckFailed'};process.exitCode=1;
  }
  report.finishedAt=new Date().toISOString();
  await writeFile(new URL(`${reportPrefix}-${run}.json`,evidence),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
  await writeFile(new URL(`${reportPrefix}-current.json`,evidence),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({passed:report.passed,run,phase:failure?.step||'finished',
    httpAfterRestart:report.checks?.passed||false,twelveTablesUnchanged:report.twelveTablesUnchanged||false,
    protectedContainersUnchanged:report.protectedContainersUnchanged,probeContainersStopped:cleanupOk,
    ...(adminProbe?{adminChecks:report.adminChecks||null}:{}),...(resetProbe?{resetChecks:report.resetChecks||null}:{}),
    ...(ensureProbe?{ensureChecks:report.ensureChecks||null}:{})}));
}
