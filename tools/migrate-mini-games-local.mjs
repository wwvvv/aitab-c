// Explicit reader-preview maintenance only. Never run at startup.
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';

const database='ddli_lite_reader_preview';
function docker(args,options={}) {
 const result=spawnSync('docker',args,{encoding:'utf8',timeout:120000,windowsHide:true,...options});
 if(result.status!==0) throw Error('Docker operation failed: '+args[0]);
 return result.stdout;
}
async function main() {
 if(process.argv.length!==3 || process.argv[2]!=='--apply') throw Error('Usage: node tools/migrate-mini-games-local.mjs --apply');
 const containers=JSON.parse(docker(['inspect','ddlitab-reader-web','ddlitab-reader-db']));
 const web=containers.find(x=>x.Name==='/ddlitab-reader-web'),db=containers.find(x=>x.Name==='/ddlitab-reader-db');
 if(!web?.State?.Running || !db?.State?.Running || web.HostConfig.NetworkMode!==`container:${db.Id}`) throw Error('Expected running reader containers sharing the database network namespace');
 const envText=await readFile(new URL('../runtime/reader-preview/db.env',import.meta.url),'utf8');
 const env={};
 for(const line of envText.split(/\r?\n/)) {
  const match=line.match(/^\s*(POSTGRES_USER|POSTGRES_PASSWORD|POSTGRES_DB)\s*=\s*(.*?)\s*$/);
  if(match) {let value=match[2];if((value.startsWith('"')&&value.endsWith('"'))||(value.startsWith("'")&&value.endsWith("'"))) value=value.slice(1,-1);env[match[1]]=value;}
 }
 if(env.POSTGRES_USER!=='ddli_reader_admin' || env.POSTGRES_DB!==database || !env.POSTGRES_PASSWORD) throw Error('Unexpected reader database configuration');
 const shared=await readFile(new URL('./mini-games-cutover.mjs',import.meta.url),'utf8');
 const sharedUrl='data:text/javascript;base64,'+Buffer.from(shared).toString('base64');
 const input=`
import pg from '/app/webos/ddli-lite/node_modules/pg/lib/index.js';
const credentials=${JSON.stringify(env)};
const database='ddli_lite_reader_preview',ownerRole='ddli_reader_owner',runtimeRole='ddli_reader_runtime';
const pool=new pg.Pool({host:'127.0.0.1',port:5432,user:credentials.POSTGRES_USER,password:credentials.POSTGRES_PASSWORD,database,connectionTimeoutMillis:5000});
const report={database,at:new Date().toISOString(),passed:false};
try {
 const {migrateDatabase,loadDatabaseMigrations,planDatabaseMigrations}=await import('/app/webos/ddli-lite/src/cloud-database.mjs');
 const {retireMiniGamesDesktop}=await import('/app/webos/ddli-lite/src/app-center-games-cutover.mjs');
 const {snapshotMiniGames,cutoverMiniGames}=await import(${JSON.stringify(sharedUrl)});
 const migrations=await loadDatabaseMigrations();
 if(migrations.at(-1)?.version!==16 || migrations.at(-2)?.version!==15) throw Error('Unexpected migration bundle');
 const history=(await pool.query('SELECT version,filename,sha256 FROM aitab_lite.schema_migrations ORDER BY version')).rows;
 const plan=planDatabaseMigrations(migrations,history);
 if(![15,16].includes(history.at(-1)?.version)) throw Error('Reader ledger must end at version 15 or 16');
 if(plan.pending.some(x=>x.version!==16)) throw Error('Unexpected pending migration');
 report.before=await snapshotMiniGames(pool);
 const outcome=await migrateDatabase({pool,database,ownerRole,runtimeRole,migrations});
 report.applied=outcome.applied;
 const cutover=await cutoverMiniGames(pool,retireMiniGamesDesktop);
 report.after=cutover.after;
 report.converted=cutover.converted;
 for(const key of ['otherDocuments','readerBooks','otherWidgets','settingsOther','historySnapshots','historyReceipts'])
  if(JSON.stringify(report.before[key])!==JSON.stringify(report.after[key])) throw Error('Protected data changed');
 report.passed=true;
} catch(error) {
 const allowed=['Unexpected migration bundle','Reader ledger must end at version 15 or 16','Unexpected pending migration','Protected data changed'];
 report.error=error.code && /^DB_[A-Z_]+$/.test(error.code) ? error.code : allowed.includes(error.message) ? error.message : 'Migration or database operation failed';
} finally {await pool.end();}
console.log(JSON.stringify(report));
`;
 const report=JSON.parse(docker(['exec','-i','ddlitab-reader-web','node','--input-type=module'],{input,maxBuffer:1024*1024}));
 await mkdir(new URL('../artifacts/',import.meta.url),{recursive:true});
 await writeFile(new URL('../artifacts/app-center-mini-games-local-migration.json',import.meta.url),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({passed:report.passed,applied:report.applied,converted:report.converted,error:report.error,report:'artifacts/app-center-mini-games-local-migration.json'}));
 if(!report.passed) process.exitCode=1;
}
main().catch(error=>{console.error(error.message);process.exitCode=1});
