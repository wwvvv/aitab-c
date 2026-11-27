// Explicit fresh local-only provisioning. Never adopts existing Docker resources.
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {readFile,writeFile,mkdir,access} from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(new URL('../source/webos/ddli-lite/package.json',import.meta.url));
const {Pool}=require('pg'), bcrypt=require('bcryptjs');
const root=new URL('../',import.meta.url), state=new URL('runtime/local2331/',root);
const container='ddlitab-2331-pg',volume='ddlitab-2331-pg-data';
function docker(args,env=process.env){const r=spawnSync('docker',args,{encoding:'utf8',env,windowsHide:true});if(r.status!==0)throw Error('Docker failed: '+args[0]);return r.stdout.trim();}
for(const args of [['inspect',container],['volume','inspect',volume]])if(spawnSync('docker',args,{stdio:'ignore',windowsHide:true}).status===0)throw Error('Resource exists; refusing adoption');
try{await access(new URL('config.json',state));throw Error('Configuration already exists');}catch(e){if(e.code!=='ENOENT')throw e;}
await mkdir(state,{recursive:true});
const admin=randomBytes(32).toString('hex'),runtime=randomBytes(32).toString('hex');
const config={DDLI_LITE_MODE:'local',DDLI_LITE_ORIGIN:'http://127.0.0.1:18148',DDLI_LITE_DATABASE_URL:`postgresql://ddlitab_runtime:${runtime}@127.0.0.1:15439/ddli_lite_2331`,DDLI_LITE_CSRF_SECRET:randomBytes(32).toString('hex')};
await writeFile(new URL('config.json',state),JSON.stringify(config,null,2),{flag:'wx',mode:0o600});
await writeFile(new URL('owner.json',state),JSON.stringify({container,volume,adminPassword:admin},null,2),{flag:'wx',mode:0o600});
docker(['volume','create','--label','project=ddlitab-2331',volume]);
docker(['run','-d','--name',container,'--label','project=ddlitab-2331','--pull','never','-p','127.0.0.1:15439:5432','-e','POSTGRES_PASSWORD','-e','POSTGRES_DB=ddli_lite_2331','-v',volume+':/var/lib/postgresql','postgres:18.6-alpine'],{...process.env,POSTGRES_PASSWORD:admin});
const pool=new Pool({host:'127.0.0.1',port:15439,user:'postgres',password:admin,database:'ddli_lite_2331',connectionTimeoutMillis:2000});
try{
 let ready=false;for(let i=0;i<40;i++){try{await pool.query('SELECT 1');ready=true;break;}catch{await new Promise(r=>setTimeout(r,500));}}
 if(!ready)throw Error('Database not ready');
 const version=(await pool.query('SHOW server_version_num')).rows[0].server_version_num;
 if(Math.floor(Number(version)/10000)!==18)throw Error('PG18 required');
 await pool.query(await readFile(new URL('source/webos/ddli-lite/schema.sql',root),'utf8'));
 await pool.query(`CREATE ROLE ddlitab_runtime LOGIN PASSWORD '${runtime}'`);
 await pool.query('GRANT USAGE ON SCHEMA aitab_lite TO ddlitab_runtime; GRANT SELECT ON ALL TABLES IN SCHEMA aitab_lite TO ddlitab_runtime; GRANT UPDATE(disabled,password_hash,nickname) ON aitab_lite.members TO ddlitab_runtime; GRANT UPDATE(revoked),INSERT ON aitab_lite.sessions TO ddlitab_runtime; GRANT INSERT,UPDATE,DELETE ON aitab_lite.login_buckets TO ddlitab_runtime; GRANT INSERT,UPDATE ON aitab_lite.documents TO ddlitab_runtime');
 const accounts=[];
 for(const username of ['localadmin','localfriend']){
  const password=randomBytes(18).toString('base64url');
  await pool.query('INSERT INTO aitab_lite.members(id,username,password_hash,nickname) VALUES($1,$2,$3,$4)',[username,username,await bcrypt.hash(password,12),username]);
  accounts.push({username,password});
 }
 await writeFile(new URL('accounts.json',state),JSON.stringify(accounts,null,2),{flag:'wx',mode:0o600});
 console.log(JSON.stringify({container,volume,postgresVersion:version,createdUsers:accounts.length,adminRoleConfigured:false}));
}finally{await pool.end();}
