import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
function docker(args){const result=spawnSync('docker',args,{cwd:root,encoding:'utf8',windowsHide:true});if(result.status!==0)throw Error(result.stderr||'Docker failed');return result.stdout;}
// Validate every resource before stopping any. Never remove containers or volumes.
const names=['ddlitab-2331-web','ddlitab-2331-pg'];
const resources=names.map(name=>JSON.parse(docker(['inspect',name]))[0]);
for(const resource of resources)assert.equal(resource.Config.Labels.project,'ddlitab-2331','Unowned container');
assert.equal(resources[0].Config.Labels['com.docker.compose.project'],'ddlitab2331');
assert.ok(resources[1].Mounts.some(m=>m.Name==='ddlitab-2331-pg-data'));
assert.deepEqual(Object.keys(resources[0].HostConfig.PortBindings),['18148/tcp']);
assert.equal(resources[0].HostConfig.PortBindings['18148/tcp'][0].HostIp,'127.0.0.1');
const backup=JSON.parse(docker(['inspect','ddlitab-2331-backup']))[0];
assert.equal(backup.Config.Labels.project,'ddlitab-2331');
assert.equal(backup.Config.Labels['com.docker.compose.project'],'ddlitab2331');
assert.equal(Object.keys(backup.HostConfig.PortBindings||{}).length,0);
names.unshift('ddlitab-2331-backup');
for(const name of names)docker(['stop','--time','30',name]);
for(const name of names)assert.equal(JSON.parse(docker(['inspect',name]))[0].State.Running,false);
console.log('DDLI Tab backup, web and PG stopped. Containers, backups and all data volumes retained.');
