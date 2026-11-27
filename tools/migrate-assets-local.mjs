// Explicit local-only maintenance. Never connects to a cloud host or replaces data.
import {readFile,writeFile,stat} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=new URL('../',import.meta.url);
const [flag,image,backup]=process.argv.slice(2);
if(flag!=='--apply'||!/^ddlitab-reader-web:gallery-[a-z0-9-]+$/.test(image||'')||!/^reader-preview-[A-Za-z0-9-]+\.dump$/.test(backup||'')||process.argv.length!==5)throw Error('Usage: node tools/migrate-assets-local.mjs --apply IMAGE BACKUP_FILENAME');
function docker(args,options={}){
 const result=spawnSync('docker',args,{encoding:'utf8',timeout:120000,windowsHide:true,maxBuffer:8*1024*1024,...options});
 if(result.status!==0)throw Error('Local Docker operation failed: '+args[0]);
 return result.stdout;
}
const containers=JSON.parse(docker(['inspect','ddlitab-reader-web','ddlitab-reader-db']));
const web=containers.find(c=>c.Name==='/ddlitab-reader-web'),db=containers.find(c=>c.Name==='/ddlitab-reader-db');
if(!web||web.State.Running||!db?.State.Running||web.HostConfig.NetworkMode!=='container:'+db.Id||db.Config.Labels?.['com.docker.compose.project']!=='ddlitabreader'||!db.Mounts.some(m=>m.Name==='ddlitab-reader-preview-data'))throw Error('Stop only the verified reader web container before maintenance; keep its database running');
const backupPath=new URL('runtime/reader-preview/backups/'+backup,root);
if(!(await stat(backupPath)).isFile())throw Error('Backup is not a regular file');
const dump=await readFile(backupPath);
if(dump.subarray(0,5).toString()!=='PGDMP')throw Error('Invalid backup archive');
docker(['exec','-i','ddlitab-reader-db','pg_restore','--list'],{input:dump});
const credentialsPath=fileURLToPath(new URL('runtime/reader-preview/db.env',root));
const input=`
import {readFile} from 'node:fs/promises';
import pg from '/app/webos/ddli-lite/node_modules/pg/lib/index.js';
import {migrateDatabase,loadDatabaseMigrations,planDatabaseMigrations,DATABASE_TABLES} from '/app/webos/ddli-lite/src/cloud-database.mjs';
const credentials={};
for(const line of (await readFile('/run/ddli-db.env','utf8')).split(/\\r?\\n/)){
 const match=line.match(/^(POSTGRES_USER|POSTGRES_PASSWORD|POSTGRES_DB)=(.*)$/);
 if(match){let value=match[2].trim();if((value.startsWith('"')&&value.endsWith('"'))||(value.startsWith("'")&&value.endsWith("'")))value=value.slice(1,-1);credentials[match[1]]=value;}
}
if(credentials.POSTGRES_USER!=='ddli_reader_admin'||credentials.POSTGRES_DB!=='ddli_lite_reader_preview'||!credentials.POSTGRES_PASSWORD)throw Error('Unexpected reader database');
const pool=new pg.Pool({host:'127.0.0.1',port:5432,user:credentials.POSTGRES_USER,password:credentials.POSTGRES_PASSWORD,database:credentials.POSTGRES_DB,max:1,connectionTimeoutMillis:5000});
const report={passed:false,at:new Date().toISOString(),database:credentials.POSTGRES_DB};
async function snapshot(){
 const result={};
 for(const table of DATABASE_TABLES.filter(t=>!['schema_migrations','assets','asset_uploads','asset_settings'].includes(t))){
  const where=table==='public_widgets'?" WHERE id<>'00000000000000000000dd13'":'';
  result[table]=(await pool.query("SELECT count(*)::int AS count,encode(sha256(convert_to(COALESCE(string_agg(row_hash,'' ORDER BY row_hash),''),'UTF8')),'hex') AS sha256 FROM (SELECT encode(sha256(convert_to(row_to_json(t)::text,'UTF8')),'hex') AS row_hash FROM aitab_lite."+table+' t'+where+') hashes')).rows[0];
 }
 return result;
}
try{
 const migrations=await loadDatabaseMigrations();
 const history=(await pool.query('SELECT version,filename,sha256 FROM aitab_lite.schema_migrations ORDER BY version')).rows;
 const plan=planDatabaseMigrations(migrations,history);
 if(![17,18,19,20].includes(history.at(-1)?.version)||plan.pending.some(m=>![18,19,20].includes(m.version)))throw Error('Unexpected migration target');
 report.before=await snapshot();
 report.applied=(await migrateDatabase({pool,database:credentials.POSTGRES_DB,ownerRole:'ddli_reader_owner',runtimeRole:'ddli_reader_runtime',migrations})).applied;
 report.after=await snapshot();
 report.existingDataUnchanged=JSON.stringify(report.before)===JSON.stringify(report.after);
 const gallery=(await pool.query("SELECT original->>'component' AS component FROM aitab_lite.public_widgets WHERE id='00000000000000000000dd13'")).rows[0];
 report.galleryRegistered=gallery?.component==='gallery';
 report.passed=report.existingDataUnchanged&&report.galleryRegistered;
}catch{report.error='Local assets migration failed; existing data was not automatically restored or discarded';}
finally{await pool.end();}
console.log(JSON.stringify(report));
`;
const report=JSON.parse(docker(['run','--rm','-i','--network','container:'+db.Id,'--mount','type=bind,source='+credentialsPath+',target=/run/ddli-db.env,readonly','--entrypoint','node',image,'--input-type=module'],{input}));
report.backup=backup;report.previousWebImage=web.Image;report.candidateImage=image;
await writeFile(new URL('artifacts/gallery-local-migration.json',root),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({passed:report.passed,applied:report.applied,existingDataUnchanged:report.existingDataUnchanged,galleryRegistered:report.galleryRegistered,error:report.error}));
if(!report.passed)process.exitCode=1;
