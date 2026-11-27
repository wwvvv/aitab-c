import {spawnSync} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const root=fileURLToPath(new URL('../',import.meta.url));
function run(args){const r=spawnSync('docker',args,{cwd:root,encoding:'utf8',windowsHide:true,maxBuffer:8e6});if(r.status!==0)throw Error(r.stderr||'Docker failed');return r.stdout;}
function inspect(kind,name){const r=spawnSync('docker',[...kind,'inspect',name],{cwd:root,encoding:'utf8',windowsHide:true});return r.status===0?JSON.parse(r.stdout)[0]:null;}
const db=inspect([],'ddlitab-2331-pg');assert.equal(db?.Config.Labels.project,'ddlitab-2331');
assert.ok(db.Mounts.some(m=>m.Name==='ddlitab-2331-pg-data'));
const existingWeb=inspect([],'ddlitab-2331-web');if(existingWeb){assert.equal(existingWeb.Config.Labels.project,'ddlitab-2331');assert.equal(existingWeb.Config.Labels['com.docker.compose.project'],'ddlitab2331');}
const existingBackup=inspect([],'ddlitab-2331-backup');if(existingBackup){assert.equal(existingBackup.Config.Labels.project,'ddlitab-2331');assert.equal(existingBackup.Config.Labels['com.docker.compose.project'],'ddlitab2331');}
const net=inspect(['network'],'ddlitab-2331-net');
if(net)assert.equal(net.Labels.project,'ddlitab-2331');else run(['network','create','--label','project=ddlitab-2331','ddlitab-2331-net']);
if(!db.NetworkSettings.Networks['ddlitab-2331-net'])run(['network','connect','--alias','ddlitab-db','ddlitab-2331-net','ddlitab-2331-pg']);
if(!db.State.Running)run(['start','ddlitab-2331-pg']);
const file=new URL('../runtime/local2331/config.json',import.meta.url);const config=JSON.parse(await readFile(file,'utf8'));
const url=new URL(config.DDLI_LITE_DATABASE_URL);assert.equal(url.hostname,'127.0.0.1');assert.equal(url.port,'15439');assert.equal(url.pathname,'/ddli_lite_2331');url.hostname='ddlitab-db';url.port='5432';
await writeFile(new URL('container.json',file),JSON.stringify({...config,DDLI_LITE_DATABASE_URL:url.href,DDLI_LITE_CONTAINER:'1'},null,2),{mode:0o600});
assert.equal(decodeURIComponent(url.username),'ddlitab_runtime');
const escape=value=>value.replaceAll('\\','\\\\').replaceAll(':','\\:');
await writeFile(new URL('backup.pgpass',file),'ddlitab-db:5432:ddli_lite_2331:ddlitab_runtime:'+escape(decodeURIComponent(url.password))+'\n',{mode:0o600});
await mkdir(new URL('scheduled-backups/',file),{recursive:true});
console.log(run(['compose','-f','source/container/compose.yaml','up','-d','--build','--wait']));
