// Explicit local-only ACL update. No schema migration or business-record deletion.
import {readFile,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
if(process.argv.length!==3||process.argv[2]!=='--apply')throw Error('Usage: node tools/apply-admin-delete-permissions.mjs --apply');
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
import {migrateDatabase,loadDatabaseMigrations,planDatabaseMigrations,RUNTIME_PRIVILEGES} from '/app/webos/ddli-lite/src/cloud-database.mjs';
const credentials=${JSON.stringify(credentials)};
const database='ddli_lite_reader_preview',ownerRole='ddli_reader_owner',runtimeRole='ddli_reader_runtime';
const pool=new pg.Pool({host:'127.0.0.1',port:5432,user:credentials.POSTGRES_USER,password:credentials.POSTGRES_PASSWORD,database,connectionTimeoutMillis:5000});
const report={at:new Date().toISOString(),database,passed:false};
try{
 const migrations=await loadDatabaseMigrations();
 const history=(await pool.query('SELECT version,filename,sha256 FROM aitab_lite.schema_migrations ORDER BY version')).rows;
 if(planDatabaseMigrations(migrations,history).pending.length)throw Error('Pending schema migrations; ACL-only update refused');
 if(!RUNTIME_PRIVILEGES.find(x=>x.table==='members')?.privileges.includes('DELETE'))throw Error('New management image is required');
 const result=await migrateDatabase({pool,database,ownerRole,runtimeRole,migrations});
 report.appliedMigrations=result.applied;
 report.deleteTables=RUNTIME_PRIVILEGES.filter(x=>x.privileges.includes('DELETE')).map(x=>x.table);
 for(const table of report.deleteTables){
  if(!(await pool.query("SELECT has_table_privilege($1,$2,'DELETE') AS allowed",[runtimeRole,'aitab_lite.'+table])).rows[0].allowed)throw Error('Runtime DELETE grant missing');
 }
 report.passed=result.applied.length===0;
}catch(error){report.error=['Pending schema migrations; ACL-only update refused','New management image is required','Runtime DELETE grant missing'].includes(error.message)?error.message:'Local ACL update failed';}
finally{await pool.end();}
console.log(JSON.stringify(report));
`;
const report=JSON.parse(docker(['exec','-i','ddlitab-reader-web','node','--input-type=module'],{input}));
await writeFile(new URL('artifacts/admin-delete-permissions.json',root),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report));
if(!report.passed)process.exitCode=1;
