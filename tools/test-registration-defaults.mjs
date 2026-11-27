import {loadItab2331Defaults} from '../source/webos/ddli-lite/src/itab-2331-defaults.mjs';
import assert from 'node:assert/strict';import {readFile,writeFile} from 'node:fs/promises';import {createRequire} from 'node:module';import {randomBytes} from 'node:crypto';
import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';import {createAuth} from '../source/webos/ddli-lite/src/auth.mjs';import {createAdmin} from '../source/webos/ddli-lite/src/admin.mjs';
const require=createRequire(new URL('../source/webos/ddli-lite/package.json',import.meta.url));const {Pool}=require('pg');const root=new URL('../',import.meta.url);
const cfg=buildConfig(JSON.parse(await readFile(new URL('runtime/local2331/config.json',root),'utf8')));assert.equal(cfg.poolOptions.database,'ddli_lite_2331');assert.equal(cfg.poolOptions.port,15439);
const pool=new Pool(cfg.poolOptions),auth=createAuth({pool}),admin=createAdmin({pool});const account=JSON.parse(await readFile(new URL('runtime/local2331/accounts.json',root),'utf8'))[0];let token,previous;const created=[];
try{
 token=(await auth.login(account.username,account.password)).token;previous=await admin.settings(token);assert.equal(previous.registration_open,false);
 const password=randomBytes(16).toString('hex'),username='reg_'+randomBytes(5).toString('hex');await assert.rejects(auth.register(username,password),e=>e.status===403);
 const input=await loadItab2331Defaults(new URL('source/vendor/itab-2.3.31',root).pathname.replace(/^\/([A-Z]:)/,'$1'));
 const desktop={schemaVersion:1,navConfig:input.navConfig,baseConfig:{...input.baseConfig,ddliDefaultProbe:'first'}};
 await admin.saveSettings(token,{expectedRevision:Number(previous.revision),registrationOpen:true,defaultDesktop:desktop});
 const templateResponse=await fetch('http://127.0.0.1:18148/catalog/desktop-template');assert.equal(templateResponse.status,200);const publicTemplate=(await templateResponse.json()).data;assert.equal(publicTemplate.baseConfig.ddliDefaultProbe,'first');
 assert.equal((await auth.registrationStatus()).registrationOpen,true);await auth.register(username,password);created.push({username,password});
 const row=(await pool.query("SELECT d.document FROM aitab_lite.documents d JOIN aitab_lite.members m ON m.id=d.owner_id WHERE m.username=$1 AND d.kind='desktop'",[username])).rows[0];assert.deepEqual(row.document,desktop);
 const current=await admin.settings(token);await admin.saveSettings(token,{expectedRevision:Number(current.revision),defaultDesktop:{...desktop,baseConfig:{...desktop.baseConfig,ddliDefaultProbe:'second'}}});
 const unchanged=(await pool.query("SELECT d.document FROM aitab_lite.documents d JOIN aitab_lite.members m ON m.id=d.owner_id WHERE m.username=$1 AND d.kind='desktop'",[username])).rows[0];assert.deepEqual(unchanged.document,desktop);
 const second={username:'managed_'+randomBytes(4).toString('hex'),password};await admin.create(token,second);created.push(second);
 const copied=(await pool.query("SELECT d.document FROM aitab_lite.documents d JOIN aitab_lite.members m ON m.id=d.owner_id WHERE m.username=$1 AND d.kind='desktop'",[second.username])).rows[0];assert.equal(copied.document.baseConfig.ddliDefaultProbe,'second');
 await writeFile(new URL('artifacts/itab-2.3.31/registration-defaults.json',root),JSON.stringify({publicTemplateReadsAdminSetting:true,closedRegistrationRejected:true,openRegistrationWorks:true,newUserSnapshot:true,existingUserNotOverwritten:true,adminCreatedUserSnapshot:true},null,2));console.log('Registration gate and default desktop snapshot verified');
}finally{
 // Restore exact prior setting values; revision deliberately remains monotonic.
 if(previous)await pool.query('UPDATE aitab_lite.site_settings SET registration_open=$1,default_desktop=$2,revision=revision+1 WHERE singleton',[previous.registration_open,previous.default_desktop]);
 if(created.length)await writeFile(new URL('runtime/local2331/registration-probe-accounts.json',root),JSON.stringify(created),{mode:0o600});
 if(token)await auth.logout(token);await pool.end();
}


