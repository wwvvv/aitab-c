// Explicit local maintenance only. Credentials pass to the existing web container over stdin.
import {readFile, mkdir, writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';

const database='ddli_lite_reader_preview';
function docker(args, options={}) {
  const result=spawnSync('docker',args,{encoding:'utf8',timeout:120000,windowsHide:true,...options});
  if(result.status!==0) throw Error('Docker operation failed: '+args[0]);
  return result.stdout;
}
async function main(){
  if(process.argv.length!==3 || process.argv[2]!=='--apply') throw Error('Usage: node tools/migrate-app-center-local.mjs --apply');
  const containers=JSON.parse(docker(['inspect','ddlitab-reader-web','ddlitab-reader-db']));
  const web=containers.find(x=>x.Name==='/ddlitab-reader-web'), db=containers.find(x=>x.Name==='/ddlitab-reader-db');
  if(!web?.State?.Running || !db?.State?.Running || web.HostConfig.NetworkMode!==`container:${db.Id}`)
    throw Error('Expected running reader containers sharing the database network namespace');
  const envText=await readFile(new URL('../runtime/reader-preview/db.env',import.meta.url),'utf8');
  const env={};
  for(const line of envText.split(/\r?\n/)) {
    const match=line.match(/^\s*(POSTGRES_USER|POSTGRES_PASSWORD|POSTGRES_DB)\s*=\s*(.*?)\s*$/);
    if(match) {let value=match[2]; if((value.startsWith('"')&&value.endsWith('"'))||(value.startsWith("'")&&value.endsWith("'"))) value=value.slice(1,-1); env[match[1]]=value;}
  }
  if(env.POSTGRES_USER!=='ddli_reader_admin' || env.POSTGRES_DB!==database || !env.POSTGRES_PASSWORD) throw Error('Unexpected reader database configuration');
  const input=`
import pg from '/app/webos/ddli-lite/node_modules/pg/lib/index.js';
import {migrateDatabase,loadDatabaseMigrations,planDatabaseMigrations} from '/app/webos/ddli-lite/src/cloud-database.mjs';
const credentials=${JSON.stringify(env)};
const database='ddli_lite_reader_preview',ownerRole='ddli_reader_owner',runtimeRole='ddli_reader_runtime';
const pool=new pg.Pool({host:'127.0.0.1',port:5432,user:credentials.POSTGRES_USER,password:credentials.POSTGRES_PASSWORD,database,connectionTimeoutMillis:5000});
const report={database,at:new Date().toISOString(),passed:false};
try {
 const migrations=await loadDatabaseMigrations();
 if(migrations.at(-1).version!==14 || migrations.at(-2).version!==13) throw Error('Unexpected migration bundle');
 const history=(await pool.query('SELECT version,filename,sha256 FROM aitab_lite.schema_migrations ORDER BY version')).rows;
 const plan=planDatabaseMigrations(migrations,history);
 if(![13,14].includes(history.at(-1)?.version)) throw Error('Reader ledger must end at version 13 or 14');
 const widget=(await pool.query("SELECT original->>'component' AS component FROM aitab_lite.public_widgets WHERE id=$1",['00000000000000000000dd12'])).rows[0];
 if(history.at(-1).version===13 && widget) throw Error('App Center widget ID is occupied');
 if(history.at(-1).version===14 && widget?.component!=='appcenter') throw Error('App Center widget ID is missing or occupied by another component');
 if(plan.pending.some(x=>x.version!==14)) throw Error('Unexpected pending migration');
 async function snapshot(){
  const result={};
  for(const [key,table,filter] of [['desktops','documents',"WHERE kind='desktop'"],['readerBooks','reader_books',''],['widgets','public_widgets','']]) {
   const query="SELECT count(*)::int AS count, encode(sha256(convert_to(COALESCE(string_agg(row_hash, '' ORDER BY row_hash), ''), 'UTF8')), 'hex') AS sha256 FROM (SELECT encode(sha256(convert_to(row_to_json(t)::text, 'UTF8')), 'hex') AS row_hash FROM aitab_lite."+table+' t '+filter+') hashes';
   result[key]=(await pool.query(query)).rows[0];
  }
  return result;
 }
 report.before=await snapshot();
 const outcome=await migrateDatabase({pool,database,ownerRole,runtimeRole,migrations});
 report.applied=outcome.applied;
 report.after=await snapshot();
 report.passed=JSON.stringify(report.before.desktops)===JSON.stringify(report.after.desktops) && JSON.stringify(report.before.readerBooks)===JSON.stringify(report.after.readerBooks) && report.after.widgets.count===report.before.widgets.count+outcome.applied.length;
 if(!report.passed) report.error='Data summary changed unexpectedly; concurrent changes may affect the comparison';
} catch(error) {report.error=error.code && /^DB_[A-Z_]+$/.test(error.code) ? error.code : ['App Center widget ID is occupied','App Center widget ID is missing or occupied by another component','Reader ledger must end at version 13 or 14','Unexpected migration bundle','Unexpected pending migration'].includes(error.message) ? error.message : 'Migration or database operation failed';}
finally {await pool.end();}
console.log(JSON.stringify(report));
`;
  const result=docker(['exec','-i','ddlitab-reader-web','node','--input-type=module'],{input,maxBuffer:1024*1024});
  const report=JSON.parse(result);
  await mkdir(new URL('../artifacts/',import.meta.url),{recursive:true});
  const destination=new URL('../artifacts/app-center-local-migration.json',import.meta.url);
  await writeFile(destination,JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({passed:report.passed,applied:report.applied,error:report.error,report:'artifacts/app-center-local-migration.json'}));
  if(!report.passed) process.exitCode=1;
}
main().catch(error=>{console.error(error.message);process.exitCode=1});
