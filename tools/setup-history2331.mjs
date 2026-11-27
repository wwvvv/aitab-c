// Fresh isolated history UI environment; never migrates or copies business data.
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,access} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';
const root=new URL('../',import.meta.url),state=new URL('runtime/history2331/',root);
try{await access(new URL('config.json',state));throw Error('History instance exists; do not overwrite');}catch(e){if(e.code!=='ENOENT')throw e;}
const owner=JSON.parse(await readFile(new URL('runtime/local2331/owner.json',root),'utf8'));
assert.equal(owner.container,'ddlitab-2331-pg');assert.equal(owner.volume,'ddlitab-2331-pg-data');
const inspected=spawnSync('docker',['inspect',owner.container],{encoding:'utf8',windowsHide:true});assert.equal(inspected.status,0);
const container=JSON.parse(inspected.stdout)[0];assert.equal(container.Config.Labels.project,'ddlitab-2331');
assert.ok(container.Mounts.some(m=>m.Name===owner.volume));assert.deepEqual(container.HostConfig.PortBindings['5432/tcp'],[{HostIp:'127.0.0.1',HostPort:'15439'}]);
const original=JSON.parse(await readFile(new URL('runtime/local2331/config.json',root),'utf8')),base=buildConfig(original);
assert.equal(base.poolOptions.database,'ddli_lite_2331');assert.equal(base.poolOptions.user,'ddlitab_runtime');assert.equal(base.poolOptions.host,'127.0.0.1');assert.equal(base.poolOptions.port,15439);
const name='ddli_lite_historyui_'+Date.now()+'_'+randomBytes(3).toString('hex');assert.match(name,/^ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$/);
const require=createRequire(new URL('../source/webos/ddli-lite/package.json',import.meta.url)),{Pool}=require('pg'),bcrypt=require('bcryptjs');
const adminConfig={host:'127.0.0.1',port:15439,user:'postgres',password:owner.adminPassword};
const control=new Pool({...adminConfig,database:'postgres'});let admin;
try{
 await control.query(`CREATE DATABASE "${name}"`);admin=new Pool({...adminConfig,database:name});
 for(const file of ['schema.sql','migrations/003-admin.sql','migrations/004-notes-v2.sql','migrations/005-history.sql'])await admin.query(await readFile(new URL('source/webos/ddli-lite/'+file,root),'utf8'));
 await admin.query(`GRANT USAGE ON SCHEMA aitab_lite TO ddlitab_runtime;
 GRANT SELECT ON ALL TABLES IN SCHEMA aitab_lite TO ddlitab_runtime;
 GRANT INSERT,UPDATE(disabled,password_hash,nickname) ON aitab_lite.members TO ddlitab_runtime;
 GRANT INSERT,UPDATE(revoked) ON aitab_lite.sessions TO ddlitab_runtime;
 GRANT INSERT,UPDATE,DELETE ON aitab_lite.login_buckets TO ddlitab_runtime;
 GRANT INSERT,UPDATE ON aitab_lite.documents,aitab_lite.notes_state,aitab_lite.notes_v2 TO ddlitab_runtime;
 GRANT UPDATE ON aitab_lite.site_settings TO ddlitab_runtime;
 GRANT INSERT ON aitab_lite.notes_receipts,aitab_lite.history_receipts TO ddlitab_runtime;
 GRANT INSERT,DELETE ON aitab_lite.history_snapshots TO ddlitab_runtime;`);
 const accounts=[];
 for(const username of ['historyadmin','historyfriend']){
  const password=randomBytes(24).toString('base64url');
  await admin.query('INSERT INTO aitab_lite.members(id,username,password_hash,nickname) VALUES($1,$1,$2,$1)',[username,await bcrypt.hash(password,12)]);accounts.push({username,password});
 }
 await admin.query("INSERT INTO aitab_lite.administrators(member_id) VALUES('historyadmin')");
 const database=new URL(original.DDLI_LITE_DATABASE_URL);database.pathname='/'+name;
 const config={...original,DDLI_LITE_ORIGIN:'http://127.0.0.1:18149',DDLI_LITE_DATABASE_URL:database.href,DDLI_LITE_CSRF_SECRET:randomBytes(32).toString('hex')};
 buildConfig(config);await mkdir(state,{recursive:true});
 for(const [file,value] of [['config.json',config],['accounts.json',accounts],['instance.json',{database:name,origin:config.DDLI_LITE_ORIGIN,cookieName:'ddlihistory2331_session'}]])await writeFile(new URL(file,state),JSON.stringify(value,null,2),{flag:'wx',mode:0o600});
 console.log({database:name,origin:config.DDLI_LITE_ORIGIN,createdAccounts:2,businessDataUntouched:true});
}finally{await admin?.end();await control.end();}
