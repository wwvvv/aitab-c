import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';
import {createAuth} from '../source/webos/ddli-lite/src/auth.mjs';
import {createAdmin} from '../source/webos/ddli-lite/src/admin.mjs';
const require=createRequire(new URL('../source/webos/ddli-lite/package.json',import.meta.url));const {Pool}=require('pg');
const root=new URL('../',import.meta.url),config=buildConfig(JSON.parse(await readFile(new URL('runtime/local2331/config.json',root),'utf8')));assert.equal(config.poolOptions.database,'ddli_lite_2331');assert.equal(config.poolOptions.port,15439);
const accounts=JSON.parse(await readFile(new URL('runtime/local2331/accounts.json',root),'utf8'));const pool=new Pool(config.poolOptions),auth=createAuth({pool}),admin=createAdmin({pool});const tokens=[];
try{
 const a=await auth.login(accounts[0].username,accounts[0].password),b=await auth.login(accounts[1].username,accounts[1].password);tokens.push(a.token,b.token);
 await assert.rejects(admin.list(b.token),e=>e.status===403);await assert.rejects(admin.list('x'.repeat(43)),e=>e.status===401);
 assert.ok((await admin.list(a.token)).some(u=>u.administrator));const settings=await admin.settings(a.token);assert.equal(settings.registration_open,false);
 const username='probe_'+randomBytes(5).toString('hex'),password=randomBytes(16).toString('hex');
 const user=await admin.create(a.token,{username,password});const login=await auth.login(username,password);tokens.push(login.token);
 await admin.setDisabled(a.token,user.id,true);assert.equal(await auth.session(login.token),null);
 await admin.setDisabled(a.token,user.id,false);assert.equal(await auth.session(login.token),null);
 const updated=randomBytes(16).toString('hex');await admin.resetPassword(a.token,user.id,updated);await assert.rejects(auth.login(username,password),e=>e.status===401);const fresh=await auth.login(username,updated);tokens.push(fresh.token);
 await assert.rejects(admin.setDisabled(a.token,a.user.id,true),e=>e.status===400);
 await writeFile(new URL('runtime/local2331/admin-probe-account.json',root),JSON.stringify({username,password:updated}),{mode:0o600});
 await writeFile(new URL('artifacts/itab-2.3.31/admin-service.json',root),JSON.stringify({ordinaryUserDenied:true,unknownSessionDenied:true,registrationClosed:true,createWorks:true,disableRevokes:true,restoreDoesNotRevive:true,passwordResetWorks:true,selfDisableRejected:true,httpRoutesConnected:false},null,2));console.log('Admin service integration checks passed');
}finally{for(const token of tokens)await auth.logout(token);await pool.end();}
