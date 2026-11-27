// Explicit local-only test/preview provisioning. Never connects to production.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import {randomBytes,randomUUID} from 'node:crypto';
import {migrateDatabase,loadDatabaseMigrations,bootstrapFirstAdministrator} from '../source/webos/ddli-lite/src/cloud-database.mjs';
const root=path.resolve(fileURLToPath(new URL('../',import.meta.url))),privateDir=path.join(root,'runtime/reader-preview');
const require=createRequire(path.join(root,'source/webos/ddli-lite/package.json')),{Pool}=require('pg'),bcrypt=require('bcryptjs');
if(process.argv.length!==3||process.argv[2]!=='--create')throw Error('Use --create for a NEW isolated reader preview only');
const container='ddlitab-reader-preview-pg',volume='ddlitab-reader-preview-data',database='ddli_lite_reader_preview',ownerRole='ddli_reader_owner',runtimeRole='ddli_reader_runtime';
const docker=(args,{input,allowFailure=false}={})=>{const r=spawnSync('docker.exe',args,{input,encoding:'utf8',timeout:60000,maxBuffer:40000});if(r.status!==0&&!allowFailure)throw Error('Docker operation failed: '+args[0]);return r;};
if(docker(['container','inspect',container],{allowFailure:true}).status===0||docker(['volume','inspect',volume],{allowFailure:true}).status===0)throw Error('Reader preview resources already exist; do not recreate');
try{await fs.access(privateDir);throw Error('Reader preview configuration already exists');}catch(e){if(e.code!=='ENOENT')throw e;}
await fs.mkdir(privateDir,{recursive:false});
const adminPassword=randomBytes(24).toString('base64url'),runtimePassword=randomBytes(24).toString('base64url'),password=randomBytes(18).toString('base64url');
await fs.writeFile(path.join(privateDir,'db.env'),`POSTGRES_USER=ddli_reader_admin\nPOSTGRES_PASSWORD=${adminPassword}\nPOSTGRES_DB=${database}\n`,{mode:0o600,flag:'wx'});
if(process.platform==='win32'){
 const who=spawnSync('whoami.exe',[],{encoding:'utf8'}).stdout.trim();const acl=spawnSync('icacls.exe',[privateDir,'/inheritance:r','/grant:r',who+':(OI)(CI)(F)','SYSTEM:(OI)(CI)(F)'],{encoding:'utf8'});if(acl.status!==0)throw Error('Cannot restrict preview credentials');
}
docker(['run','-d','--name',container,'--label','ddli.project=ddlitab','--label','ddli.purpose=reader-preview','--restart','unless-stopped','--memory','256m','--env-file',path.join(privateDir,'db.env'),'-p','127.0.0.1:15469:5432','--mount','type=volume,src='+volume+',dst=/var/lib/postgresql','postgres:18.6-alpine']);
let ready=false;for(let n=0;n<30;n++){if(docker(['exec',container,'pg_isready','-h','127.0.0.1','-U','ddli_reader_admin','-d',database],{allowFailure:true}).status===0){ready=true;break;}await new Promise(r=>setTimeout(r,500));}if(!ready)throw Error('New reader database not ready');
const pool=new Pool({host:'127.0.0.1',port:15469,user:'ddli_reader_admin',password:adminPassword,database,max:1});
try{
 await pool.query('CREATE ROLE '+ownerRole+' NOLOGIN');
 await pool.query("CREATE ROLE "+runtimeRole+" LOGIN PASSWORD '"+runtimePassword+"'");
 await pool.query('ALTER DATABASE '+database+' OWNER TO '+ownerRole);
 const migrations=await loadDatabaseMigrations(),result=await migrateDatabase({pool,database,ownerRole,runtimeRole,migrations});
 await bootstrapFirstAdministrator({pool,database,ownerRole,username:'reader_admin',password,migrations});
 for(const username of ['reader_demo','reader_other'])await pool.query('INSERT INTO aitab_lite.members(id,username,password_hash,nickname) VALUES($1,$2,$3,$2)',[randomUUID(),username,await bcrypt.hash(password,12)]);
 const config={DDLI_LITE_MODE:'local',DDLI_LITE_ORIGIN:'http://127.0.0.1:18139',DDLI_LITE_DATABASE_URL:`postgresql://${runtimeRole}:${runtimePassword}@127.0.0.1:15469/${database}`,DDLI_LITE_CSRF_SECRET:randomBytes(32).toString('hex')};
 await fs.writeFile(path.join(privateDir,'config.json'),JSON.stringify(config,null,2)+'\n',{mode:0o600,flag:'wx'});
 await fs.writeFile(path.join(privateDir,'accounts.json'),JSON.stringify({accounts:['reader_admin','reader_demo','reader_other'].map(username=>({username,password}))},null,2)+'\n',{mode:0o600,flag:'wx'});
 const report={passed:true,createdAt:new Date().toISOString(),container,volume,origin:config.DDLI_LITE_ORIGIN,migrations:result.applied,credentials:'runtime/reader-preview/accounts.json',productionChanged:false};
 await fs.writeFile(path.join(root,'artifacts/native-reader-setup.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(report));
}finally{await pool.end();}
