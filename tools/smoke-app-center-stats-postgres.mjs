// Isolated disposable fixture only; never pulls images or connects to reader-preview.
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import pg from '../source/webos/ddli-lite/node_modules/pg/lib/index.js';
import {migrateDatabase,loadDatabaseMigrations} from '../source/webos/ddli-lite/src/cloud-database.mjs';

const name='ddlitab-app-center-stats-test-'+randomBytes(8).toString('hex');
const password=randomBytes(32).toString('hex');
const database='ddli_lite_fixture',ownerRole='ddli_stats_owner',runtimeRole='ddli_stats_runtime';
const cwd=fileURLToPath(new URL('../source/webos/ddli-lite/',import.meta.url));
const report={at:new Date().toISOString(),isolated:true,passed:false};
function docker(args,env=process.env){
 const result=spawnSync('docker',args,{env,encoding:'utf8',timeout:60000,windowsHide:true});
 if(result.status!==0)throw Error('Docker operation failed: '+args[0]);
 return result.stdout.trim();
}
let created=false,admin;
try{
 docker(['run','--pull=never','-d','--name',name,'--label','io.ddli.scope=app-center-stats-disposable-test','-p','127.0.0.1::5432','--tmpfs','/var/lib/postgresql:rw','-e','POSTGRES_PASSWORD','-e','POSTGRES_DB='+database,'postgres:18.6-alpine'],{...process.env,POSTGRES_PASSWORD:password});
 created=true;
 const port=docker(['port',name,'5432/tcp']).match(/^127\.0\.0\.1:(\d+)$/)?.[1];
 if(!port)throw Error('Expected loopback port');
 const adminUrl=`postgresql://postgres:${password}@127.0.0.1:${port}/${database}`;
 const runtimeUrl=`postgresql://${runtimeRole}:${password}@127.0.0.1:${port}/${database}`;
 admin=new pg.Pool({connectionString:adminUrl,connectionTimeoutMillis:1000});
 let ready=false;
 for(let i=0;i<40;i++){try{await admin.query('SELECT 1');ready=true;break}catch{await new Promise(resolve=>setTimeout(resolve,500))}}
 if(!ready)throw Error('Isolated PostgreSQL not ready');
 await admin.query(`CREATE ROLE ${ownerRole} NOLOGIN; CREATE ROLE ${runtimeRole} LOGIN PASSWORD '${password}'; ALTER DATABASE ${database} OWNER TO ${ownerRole}`);
 const migrations=await loadDatabaseMigrations();
 const options={pool:admin,database,ownerRole,runtimeRole,migrations};
 const first=await migrateDatabase(options),second=await migrateDatabase(options);
 if(!first.applied.includes(15)||second.applied.length)throw Error('Stats migration replay failed');
 report.migrations=first.applied;report.replayApplied=second.applied;
 const result=spawnSync(process.execPath,['--test','tests/app-center-stats-postgres.contract.mjs'],{cwd,env:{...process.env,DDLI_LITE_TEST_DB:runtimeUrl,DDLI_LITE_TEST_ADMIN:adminUrl},encoding:'utf8',timeout:120000,windowsHide:true});
 if(result.stdout)console.log(result.stdout.replaceAll(password,'[REDACTED]'));
 if(result.stderr)console.error(result.stderr.replaceAll(password,'[REDACTED]'));
 if(result.status!==0)throw Error('Stats PostgreSQL contract failed');
 report.contractPassed=true;report.passed=true;
}catch(error){report.error=/^(Docker operation failed:|Expected loopback port|Isolated PostgreSQL not ready|Stats migration replay failed|Stats PostgreSQL contract failed)/.test(error.message)?error.message:'Fixture database operation failed'}
finally{
 if(admin)await admin.end().catch(()=>{report.passed=false;report.error='Fixture connection cleanup failed'});
 if(created){try{docker(['rm','-f',name]);report.containerRemoved=true}catch{report.passed=false;report.containerRemoved=false;report.error='Disposable container cleanup failed: '+name}}
 await mkdir(new URL('../artifacts/',import.meta.url),{recursive:true});
 await writeFile(new URL('../artifacts/app-center-stats-postgres.json',import.meta.url),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify(report));
 if(!report.passed)process.exitCode=1;
}
