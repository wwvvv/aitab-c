// Explicit maintenance of the local reader preview only; never run at startup.
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {removedComponents} from '../source/webos/ddli-lite/src/retired-components.mjs';

function docker(args,options={}) {
 const result=spawnSync('docker',args,{encoding:'utf8',timeout:120000,windowsHide:true,...options});
 if(result.status!==0) throw Error('Docker operation failed: '+args[0]);
 return result.stdout;
}
async function main() {
 if(process.argv.length!==3 || process.argv[2]!=='--apply') throw Error('Usage: node tools/remove-retired-components-local.mjs --apply');
 const containers=JSON.parse(docker(['inspect','ddlitab-reader-web','ddlitab-reader-db']));
 const web=containers.find(x=>x.Name==='/ddlitab-reader-web'),db=containers.find(x=>x.Name==='/ddlitab-reader-db');
 const ports=db?.NetworkSettings?.Ports?.['18139/tcp'];
 if(!web?.State?.Running || !db?.State?.Running || web.HostConfig.NetworkMode!==`container:${db.Id}` || !Array.isArray(ports) || ports.length!==1 || ports[0].HostIp!=='127.0.0.1' || ports[0].HostPort!=='18139') throw Error('Unexpected local reader containers or port');
 const credentials={};
 for(const line of (await readFile(new URL('../runtime/reader-preview/db.env',import.meta.url),'utf8')).split(/\r?\n/)) {
  const match=line.match(/^\s*(POSTGRES_USER|POSTGRES_PASSWORD|POSTGRES_DB)\s*=\s*(.*?)\s*$/);
  if(match) {let value=match[2];if((value.startsWith('"')&&value.endsWith('"'))||(value.startsWith("'")&&value.endsWith("'"))) value=value.slice(1,-1);credentials[match[1]]=value;}
 }
 if(credentials.POSTGRES_USER!=='ddli_reader_admin' || credentials.POSTGRES_DB!=='ddli_lite_reader_preview' || !credentials.POSTGRES_PASSWORD) throw Error('Unexpected reader database configuration');
 const shared=await readFile(new URL('./retired-components-cutover.mjs',import.meta.url),'utf8');
 const sharedUrl='data:text/javascript;base64,'+Buffer.from(shared).toString('base64');
 const input=`
import pg from '/app/webos/ddli-lite/node_modules/pg/lib/index.js';
const credentials=${JSON.stringify(credentials)};
const pool=new pg.Pool({host:'127.0.0.1',port:5432,user:credentials.POSTGRES_USER,password:credentials.POSTGRES_PASSWORD,database:credentials.POSTGRES_DB,connectionTimeoutMillis:5000});
const report={database:'ddli_lite_reader_preview',at:new Date().toISOString(),passed:false};
try {
 const {removeRetiredDesktop,removedComponents}=await import('/app/webos/ddli-lite/src/retired-components.mjs');
 if(JSON.stringify(removedComponents)!==JSON.stringify(${JSON.stringify(removedComponents)})) throw Error('Reader image retirement manifest differs');
 const identity=(await pool.query('SELECT current_database() AS database,current_user AS username')).rows[0];
 if(identity.database!=='ddli_lite_reader_preview' || identity.username!=='ddli_reader_admin') throw Error('Unexpected reader database identity');
 const {removeRetiredComponents}=await import(${JSON.stringify(sharedUrl)});
 Object.assign(report,await removeRetiredComponents(pool,removeRetiredDesktop,removedComponents));
 report.passed=true;
} catch(error) {
 const allowed=['Reader image retirement manifest differs','Unexpected reader database identity','Invalid desktop conversion','Invalid template conversion','Desktop conversion is not idempotent','Template conversion is not idempotent','Stored desktop differs','Stored template differs','Protected data changed'];
 report.error=allowed.includes(error.message)?error.message:'Database operation failed';
} finally {await pool.end();}
console.log(JSON.stringify(report));
`;
 const report=JSON.parse(docker(['exec','-i','ddlitab-reader-web','node','--input-type=module'],{input,maxBuffer:1024*1024}));
 await mkdir(new URL('../artifacts/',import.meta.url),{recursive:true});
 await writeFile(new URL('../artifacts/retired-components-local-removal.json',import.meta.url),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({passed:report.passed,converted:report.converted,error:report.error,report:'artifacts/retired-components-local-removal.json'}));
 if(!report.passed) process.exitCode=1;
}
main().catch(error=>{console.error(error.message);process.exitCode=1});
