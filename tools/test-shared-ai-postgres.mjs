// Disposable local PostgreSQL 18 fixture. Never reads private configuration or
// touches the existing reader-preview database. No model or cloud request.
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import pg from '../source/webos/ddli-lite/node_modules/pg/lib/index.js';
import {migrateDatabase} from '../source/webos/ddli-lite/src/cloud-database.mjs';

const name='ddlitab-ai-test-'+randomBytes(6).toString('hex');
const password=randomBytes(32).toString('hex');
const database='ddli_lite_fixture',ownerRole='ddli_ai_owner',runtimeRole='ddli_ai_runtime';
const cwd=fileURLToPath(new URL('../source/webos/ddli-lite/',import.meta.url));
function docker(args,env=process.env){
 const result=spawnSync('docker',args,{env,encoding:'utf8',timeout:60000,windowsHide:true});
 if(result.status!==0)throw Error('Isolated Docker command failed: '+args[0]);
 return result.stdout.trim();
}
let created=false,admin;
try{
 docker(['run','--pull=never','-d','--name',name,'--label','io.ddli.scope=ai-disposable-test','-p','127.0.0.1::5432','--tmpfs','/var/lib/postgresql:rw','-e','POSTGRES_PASSWORD','-e','POSTGRES_DB='+database,'postgres:18.6-alpine'],{...process.env,POSTGRES_PASSWORD:password});
 created=true;
 const port=docker(['port',name,'5432/tcp']).match(/^127\.0\.0\.1:(\d+)$/)?.[1];
 if(!port)throw Error('Expected loopback binding');
 const adminUrl=`postgresql://postgres:${password}@127.0.0.1:${port}/${database}`;
 admin=new pg.Pool({connectionString:adminUrl,connectionTimeoutMillis:1000});
 let ready=false;
 for(let i=0;i<40;i++){try{await admin.query('SELECT 1');ready=true;break}catch{await new Promise(resolve=>setTimeout(resolve,500))}}
 if(!ready)throw Error('Isolated PostgreSQL not ready');
 await admin.query(`CREATE ROLE ${ownerRole} NOLOGIN; CREATE ROLE ${runtimeRole} LOGIN PASSWORD '${password}'; ALTER DATABASE ${database} OWNER TO ${ownerRole}`);
 const first=await migrateDatabase({pool:admin,database,ownerRole,runtimeRole});
 const second=await migrateDatabase({pool:admin,database,ownerRole,runtimeRole});
 if(!first.applied.includes(13)||second.applied.length)throw Error('AI migration not idempotent');
 const result=spawnSync(process.execPath,['--test','tests/ai-postgres.contract.mjs'],{cwd,env:{...process.env,DDLI_LITE_TEST_DB:adminUrl.replace('postgres:',runtimeRole+':'),DDLI_LITE_TEST_ADMIN:adminUrl},encoding:'utf8',timeout:120000,windowsHide:true});
 console.log((result.stdout||'').replaceAll(password,'[REDACTED]'));
 if(result.stderr)console.error(result.stderr.replaceAll(password,'[REDACTED]'));
 if(result.status!==0)throw Error('AI PostgreSQL contract failed');
 const {rows:[privileges]}=await admin.query(`SELECT has_table_privilege($1,'aitab_lite.ai_runs','DELETE') AS ledger_delete,has_column_privilege($1,'aitab_lite.ai_accounts','token_limit','UPDATE') AS quota_write,has_column_privilege($1,'aitab_lite.ai_accounts','used','UPDATE') AS settle_write`,[runtimeRole]);
 if(privileges.ledger_delete||privileges.quota_write||!privileges.settle_write)throw Error('AI runtime privilege boundary invalid');
 console.log(JSON.stringify({passed:true,pg:18,migration:13,idempotent:true,isolated:true,leastPrivilege:true}));
}catch(error){console.error(error.message);process.exitCode=1}
finally{
 if(admin)await admin.end();
 if(created){try{docker(['rm','-f',name]);console.log('Disposable AI PostgreSQL fixture removed')}catch{console.error('Cleanup failed: '+name);process.exitCode=1}}
}
