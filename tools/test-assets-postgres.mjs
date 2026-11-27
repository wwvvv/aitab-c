// Disposable loopback-only PostgreSQL; never reads private or deployed configuration.
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import pg from '../source/webos/ddli-lite/node_modules/pg/lib/index.js';
import {migrateDatabase} from '../source/webos/ddli-lite/src/cloud-database.mjs';
const name='ddlitab-assets-test-'+randomBytes(6).toString('hex'),password=randomBytes(32).toString('hex');
const database='ddli_lite_fixture',ownerRole='ddli_assets_owner',runtimeRole='ddli_assets_runtime';
const cwd=fileURLToPath(new URL('../source/webos/ddli-lite/',import.meta.url));
function docker(args,env=process.env){const result=spawnSync('docker',args,{env,encoding:'utf8',timeout:60000,windowsHide:true});if(result.status!==0)throw Error('Isolated Docker command failed: '+args[0]);return result.stdout.trim();}
let created=false,admin;
try{
 docker(['run','--pull=never','-d','--name',name,'--label','io.ddli.scope=assets-disposable-test','-p','127.0.0.1::5432','--tmpfs','/var/lib/postgresql:rw','-e','POSTGRES_PASSWORD','-e','POSTGRES_DB='+database,'postgres:18.6-alpine'],{...process.env,POSTGRES_PASSWORD:password});created=true;
 const port=docker(['port',name,'5432/tcp']).match(/^127\.0\.0\.1:(\d+)$/)?.[1];if(!port)throw Error('Expected loopback binding');
 const adminUrl=`postgresql://postgres:${password}@127.0.0.1:${port}/${database}`;
 admin=new pg.Pool({connectionString:adminUrl,connectionTimeoutMillis:1000});let ready=false;
 for(let i=0;i<40;i++){try{await admin.query('SELECT 1');ready=true;break;}catch{await new Promise(resolve=>setTimeout(resolve,500));}}
 if(!ready)throw Error('Isolated PostgreSQL not ready');
 await admin.query(`CREATE ROLE ${ownerRole} NOLOGIN; CREATE ROLE ${runtimeRole} LOGIN PASSWORD '${password}'; ALTER DATABASE ${database} OWNER TO ${ownerRole}`);
 await migrateDatabase({pool:admin,database,ownerRole,runtimeRole});
 for(const tests of [['tests/asset-settings-postgres.contract.mjs'],['tests/assets-service.test.mjs','tests/assets-postgres.contract.mjs']]){
  const result=spawnSync(process.execPath,['--test','--test-concurrency=1',...tests],{cwd,env:{...process.env,DDLI_LITE_TEST_DB:adminUrl.replace('postgres:',runtimeRole+':'),DDLI_LITE_TEST_ADMIN:adminUrl},encoding:'utf8',timeout:180000,windowsHide:true});
  console.log((result.stdout||'').replaceAll(password,'[REDACTED]'));if(result.stderr)console.error(result.stderr.replaceAll(password,'[REDACTED]'));if(result.status!==0)throw Error('Assets PostgreSQL contract failed');
 }
 console.log(JSON.stringify({passed:true,pg:18,isolated:true}));
}catch(error){console.error(error.message);process.exitCode=1;}
finally{if(admin)await admin.end();if(created){try{docker(['rm','-f',name]);console.log('Disposable assets PostgreSQL fixture removed');}catch{console.error('Cleanup failed: '+name);process.exitCode=1;}}}
