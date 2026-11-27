// Explicit local-only migration. Reuses the reader database, accounts and data volume.
import {readFile,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
if(process.argv.length!==3||process.argv[2]!=='--apply')throw Error('Usage: node tools/migrate-app-management-local.mjs --apply');
const root=new URL('../',import.meta.url);
function docker(args,options={}){
 const result=spawnSync('docker',args,{encoding:'utf8',timeout:120000,windowsHide:true,maxBuffer:1024*1024,...options});
 if(result.status!==0)throw Error('Local Docker operation failed: '+args[0]);
 return result.stdout;
}
const containers=JSON.parse(docker(['inspect','ddlitab-reader-web','ddlitab-reader-db']));
const web=containers.find(x=>x.Name==='/ddlitab-reader-web'),db=containers.find(x=>x.Name==='/ddlitab-reader-db');
if(!web?.State?.Running||!db?.State?.Running||web.HostConfig.NetworkMode!==`container:${db.Id}`)throw Error('Unexpected local reader containers');
const credentials={};
for(const line of (await readFile(new URL('runtime/reader-preview/db.env',root),'utf8')).split(/\r?\n/)){
 const match=line.match(/^\s*(POSTGRES_USER|POSTGRES_PASSWORD|POSTGRES_DB)\s*=\s*(.*?)\s*$/);
 if(match){let value=match[2];if((value.startsWith('"')&&value.endsWith('"'))||(value.startsWith("'")&&value.endsWith("'")))value=value.slice(1,-1);credentials[match[1]]=value;}
}
if(credentials.POSTGRES_USER!=='ddli_reader_admin'||credentials.POSTGRES_DB!=='ddli_lite_reader_preview'||!credentials.POSTGRES_PASSWORD)throw Error('Unexpected local reader database');
const input=`
import pg from '/app/webos/ddli-lite/node_modules/pg/lib/index.js';
import {migrateDatabase,loadDatabaseMigrations,planDatabaseMigrations,DATABASE_TABLES} from '/app/webos/ddli-lite/src/cloud-database.mjs';
import {appCenterCatalog} from '/app/webos/ddli-lite/src/app-center-catalog.mjs';
const credentials=${JSON.stringify(credentials)};
const database='ddli_lite_reader_preview',ownerRole='ddli_reader_owner',runtimeRole='ddli_reader_runtime';
const pool=new pg.Pool({host:'127.0.0.1',port:5432,user:credentials.POSTGRES_USER,password:credentials.POSTGRES_PASSWORD,database,connectionTimeoutMillis:5000});
const report={at:new Date().toISOString(),database,passed:false};
async function snapshot(){
 const result={};
 for(const table of DATABASE_TABLES.filter(x=>!['app_center_apps','schema_migrations'].includes(x))){
  result[table]=(await pool.query("SELECT count(*)::int AS count,encode(sha256(convert_to(COALESCE(string_agg(row_hash,'' ORDER BY row_hash),''),'UTF8')),'hex') AS sha256 FROM (SELECT encode(sha256(convert_to(row_to_json(t)::text,'UTF8')),'hex') AS row_hash FROM aitab_lite."+table+' t) hashes')).rows[0];
 }
 return result;
}
try{
 const migrations=await loadDatabaseMigrations();
 const history=(await pool.query('SELECT version,filename,sha256 FROM aitab_lite.schema_migrations ORDER BY version')).rows;
 const plan=planDatabaseMigrations(migrations,history);
 if(![16,17].includes(history.at(-1)?.version)||plan.pending.some(x=>x.version!==17))throw Error('Unexpected migration target');
 report.before=await snapshot();
 const outcome=await migrateDatabase({pool,database,ownerRole,runtimeRole,migrations});report.applied=outcome.applied;
 report.after=await snapshot();
 report.webApps=(await pool.query('SELECT count(*)::int AS n FROM aitab_lite.app_center_apps')).rows[0].n;
 report.seedCount=appCenterCatalog.length;
 report.existingTablesUnchanged=JSON.stringify(report.before)===JSON.stringify(report.after);
 report.passed=report.existingTablesUnchanged&&(!outcome.applied.includes(17)||report.webApps===appCenterCatalog.length);
 if(!report.passed)report.error='Existing data changed during migration or imported application count differs';
}catch(error){report.error=error.message==='Unexpected migration target'?error.message:'Local application migration failed';}
finally{await pool.end();}
console.log(JSON.stringify(report));
`;
const report=JSON.parse(docker(['exec','-i','ddlitab-reader-web','node','--input-type=module'],{input}));
await writeFile(new URL('artifacts/app-management-local-migration.json',root),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({passed:report.passed,applied:report.applied,webApps:report.webApps,existingTablesUnchanged:report.existingTablesUnchanged,error:report.error}));
if(!report.passed)process.exitCode=1;
