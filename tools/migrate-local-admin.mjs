import {readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const require=createRequire(new URL('../source/webos/ddli-lite/package.json',import.meta.url));const {Pool}=require('pg');
const root=new URL('../',import.meta.url),owner=JSON.parse(await readFile(new URL('runtime/local2331/owner.json',root),'utf8'));
assert.equal(owner.container,'ddlitab-2331-pg');
const checked=spawnSync('docker',['inspect',owner.container],{encoding:'utf8',windowsHide:true});assert.equal(checked.status,0);assert.equal(JSON.parse(checked.stdout)[0].Config.Labels.project,'ddlitab-2331');
const pool=new Pool({host:'127.0.0.1',port:15439,user:'postgres',password:owner.adminPassword,database:'ddli_lite_2331'});
try{
 if((await pool.query("SELECT to_regclass('aitab_lite.administrators') AS existing")).rows[0].existing)throw Error('Admin migration already present; review instead of overwriting');
 await pool.query(await readFile(new URL('source/webos/ddli-lite/migrations/003-admin.sql',root),'utf8'));
 await pool.query("INSERT INTO aitab_lite.administrators(member_id) SELECT id FROM aitab_lite.members WHERE username='localadmin'");
 await pool.query('GRANT SELECT ON aitab_lite.administrators TO ddlitab_runtime; GRANT SELECT,UPDATE ON aitab_lite.site_settings TO ddlitab_runtime; GRANT INSERT,UPDATE(password_hash,nickname) ON aitab_lite.members TO ddlitab_runtime');
 console.log('Local admin migration applied; registration defaults closed');
}finally{await pool.end();}
