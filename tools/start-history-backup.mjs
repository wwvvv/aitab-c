// Dedicated history DB scheduler. Does not migrate, restore, or restart web/PG.
import {spawnSync} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
function run(args){const r=spawnSync('docker',args,{cwd:root,encoding:'utf8',windowsHide:true,maxBuffer:8e6});if(r.status!==0)throw Error('Docker failed: '+args[0]);return r.stdout;}
const pg=JSON.parse(run(['inspect','ddlitab-2331-pg']))[0];
assert.equal(pg.Config.Labels.project,'ddlitab-2331');
assert.ok(pg.Mounts.some(m=>m.Name==='ddlitab-2331-pg-data'));assert.ok(pg.State.Running);
assert.ok(pg.NetworkSettings.Networks['ddlitab-2331-net'].Aliases.includes('ddlitab-db'));
const net=JSON.parse(run(['network','inspect','ddlitab-2331-net']))[0];assert.equal(net.Labels.project,'ddlitab-2331');
const existing=spawnSync('docker',['inspect','ddlitab-history2331-backup'],{encoding:'utf8',windowsHide:true});
if(existing.status===0){const c=JSON.parse(existing.stdout)[0];assert.equal(c.Config.Labels.project,'ddlitab-history2331');assert.equal(c.Config.Labels['com.docker.compose.project'],'ddlitabhistory2331backup');}
const state=new URL('../runtime/history2331/',import.meta.url);
const config=JSON.parse(await readFile(new URL('config.json',state),'utf8')),checked=buildConfig(config);
assert.equal(checked.origin,'http://127.0.0.1:18149');assert.equal(checked.poolOptions.host,'127.0.0.1');assert.equal(checked.poolOptions.port,15439);
const database=checked.poolOptions.database;assert.match(database,/^ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$/);
const instance=JSON.parse(await readFile(new URL('instance.json',state),'utf8'));assert.equal(instance.database,database);assert.equal(instance.origin,checked.origin);
const url=new URL(config.DDLI_LITE_DATABASE_URL);assert.equal(decodeURIComponent(url.username),'ddlitab_runtime');
const password=decodeURIComponent(url.password);assert.ok(!/[\r\n]/.test(password));
const escape=value=>value.replaceAll('\\','\\\\').replaceAll(':','\\:');
await writeFile(new URL('backup.pgpass',state),'ddlitab-db:5432:'+database+':ddlitab_runtime:'+escape(password)+'\n',{mode:0o600});
await writeFile(new URL('backup.database',state),database+'\n',{mode:0o600});
await mkdir(new URL('scheduled-backups/',state),{recursive:true});
console.log(run(['compose','-f','source/container/compose.history-backup.yaml','up','-d','--wait']));
