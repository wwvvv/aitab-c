// Stop only 18149 web + its scheduler. Never stop PG or the protected 18148 site.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';
const root=new URL('../',import.meta.url),cwd=fileURLToPath(root);
const config=buildConfig(JSON.parse(await readFile(new URL('runtime/history2331/config.json',root),'utf8')));
const instance=JSON.parse(await readFile(new URL('runtime/history2331/instance.json',root),'utf8'));
const recoveryMode=Boolean(instance.recovery?.run);assert.equal(instance.database,config.poolOptions.database);
assert.equal(config.origin,'http://127.0.0.1:18149');assert.match(config.poolOptions.database,/^ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$/);
function run(args){const r=spawnSync('docker',args,{cwd,encoding:'utf8',windowsHide:true,timeout:45000,maxBuffer:2e6});if(r.status!==0)throw Error('Docker command failed: '+args[0]);return r.stdout;}
const inspect=name=>JSON.parse(run(['inspect',name]))[0];
const fingerprint=c=>({id:c.Id,startedAt:c.State.StartedAt,running:c.State.Running});
const protectedNames=['ddlitab-2331-web','ddlitab-2331-pg','ddlitab-2331-backup'];
function protectedSnapshot(){return Object.fromEntries(protectedNames.map(name=>{
 const p=spawnSync('docker',['inspect',name],{cwd,encoding:'utf8',windowsHide:true,timeout:10000});
 if(p.status!==0){
  assert.ok(recoveryMode&&name!=='ddlitab-2331-pg'&&/No such (?:object|container)/i.test(p.stderr||''),'Protected container unavailable');
  return [name,null];
 }
 const c=JSON.parse(p.stdout)[0];assert.equal(c.Config.Labels.project,'ddlitab-2331');return [name,fingerprint(c)];
}));}
const protectedBefore=protectedSnapshot();
const targets=[['ddlitab-history2331-backup','ddlitabhistory2331backup'],['ddlitab-history2331-web','ddlitabhistory2331']];
for(const [name,compose] of targets){const c=inspect(name);assert.equal(c.Config.Labels.project,'ddlitab-history2331');assert.equal(c.Config.Labels['com.docker.compose.project'],compose);assert.equal(c.HostConfig.ReadonlyRootfs,true);}
assert.deepEqual(inspect('ddlitab-history2331-web').HostConfig.PortBindings,{'18149/tcp':[{HostIp:'127.0.0.1',HostPort:'18149'}]});
const stopped=[];for(const [name] of targets){if(inspect(name).State.Running)run(['stop','--time','15',name]);assert.equal(inspect(name).State.Running,false);stopped.push(name);}
const protectedAfter=protectedSnapshot();assert.deepEqual(protectedAfter,protectedBefore);
const report={checkedAt:new Date().toISOString(),stopped,protectedContainersUnchanged:true,protectedBefore,protectedAfter,recoveryMode,postgresStopped:false,deletedContainersOrVolumes:false};
await writeFile(new URL('artifacts/itab-2.3.31/history-stop.json',root),JSON.stringify(report,null,2)+'\n');console.log(report);
