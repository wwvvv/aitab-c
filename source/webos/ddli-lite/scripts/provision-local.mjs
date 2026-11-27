import {spawnSync} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {readFile,writeFile,mkdir,cp,access} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import pg from 'pg'
import bcrypt from 'bcryptjs'
const root=new URL('../',import.meta.url), state=new URL('../.local/',import.meta.url)
const name='ddli-lite-local-pg18', volume='ddli-lite-local-pg18-data'
function docker(args,env=process.env){const r=spawnSync('docker',args,{encoding:'utf8',env});if(r.status!==0)throw Error('Docker operation failed: '+args[0]);return r.stdout.trim()}
await mkdir(state,{recursive:true})
const configFile=new URL('../.env.local',import.meta.url)
let config
try{config=JSON.parse(await readFile(configFile,'utf8'))}catch(e){if(e.code!=='ENOENT')throw e}
if(!config){
 if(spawnSync('docker',['inspect',name],{stdio:'ignore'}).status===0||spawnSync('docker',['volume','inspect',volume],{stdio:'ignore'}).status===0)throw Error('Existing resource without owned config; refusing adoption')
 const admin=randomBytes(32).toString('hex'),runtime=randomBytes(32).toString('hex')
 config={DDLI_LITE_MODE:'local',DDLI_LITE_ORIGIN:'http://127.0.0.1:18138',DDLI_LITE_DATABASE_URL:`postgresql://lite_runtime:${runtime}@127.0.0.1:15438/ddli_lite_local`,DDLI_LITE_CSRF_SECRET:randomBytes(32).toString('hex'),adminPassword:admin,runtimePassword:runtime}
 await writeFile(configFile,JSON.stringify(config),{flag:'wx',mode:0o600})
}
if(spawnSync('docker',['inspect',name],{stdio:'ignore'}).status!==0){
 docker(['volume','create','--label','io.ddli.scope=lite-local-persistent',volume])
 docker(['run','-d','--pull=never','--name',name,'--label','io.ddli.scope=lite-local-persistent','--restart','unless-stopped','-p','127.0.0.1:15438:5432','--mount',`type=volume,source=${volume},target=/var/lib/postgresql`,'-e','POSTGRES_PASSWORD','-e','POSTGRES_DB=ddli_lite_local','postgres:18.6-alpine'],{...process.env,POSTGRES_PASSWORD:config.adminPassword})
}else{
 const meta=JSON.parse(docker(['inspect',name]))[0]
 if(meta.Config.Labels?.['io.ddli.scope']!=='lite-local-persistent'||!meta.Mounts.some(m=>m.Name===volume&&m.Destination==='/var/lib/postgresql'))throw Error('Resource ownership mismatch')
 docker(['start',name])
}
const pool=new pg.Pool({host:'127.0.0.1',port:15438,user:'postgres',password:config.adminPassword,database:'ddli_lite_local',connectionTimeoutMillis:1000})
try{
 let ready=false;for(let i=0;i<60;i++){try{await pool.query('SELECT 1');ready=true;break}catch{await new Promise(r=>setTimeout(r,1000))}}if(!ready)throw Error('DB unavailable')
 const schemas=await pool.query("SELECT to_regnamespace('itab_lite') IS NOT NULL AS old_schema, to_regnamespace('aitab_lite') IS NOT NULL AS new_schema")
 if(schemas.rows[0].old_schema)throw Error(schemas.rows[0].new_schema
  ? 'Both database schemas exist; refusing to proceed'
  : 'Old database schema exists; stop the app, back up, then run node scripts/rename-pg-schema.mjs --local')
 const exists=await pool.query("SELECT to_regclass('aitab_lite.schema_version') AS table")
 if(schemas.rows[0].new_schema && !exists.rows[0].table)throw Error('Existing database schema is incomplete; refusing to initialize over it')
 if(!exists.rows[0].table){
 await pool.query(await readFile(new URL('../schema.sql',import.meta.url),'utf8'))
 await pool.query(`CREATE ROLE lite_runtime LOGIN PASSWORD '${config.runtimePassword}'`)
 await pool.query(`GRANT USAGE ON SCHEMA aitab_lite TO lite_runtime; GRANT SELECT ON ALL TABLES IN SCHEMA aitab_lite TO lite_runtime; GRANT UPDATE(disabled,password_hash,nickname) ON aitab_lite.members TO lite_runtime; GRANT UPDATE(revoked),INSERT ON aitab_lite.sessions TO lite_runtime; GRANT INSERT,UPDATE,DELETE ON aitab_lite.login_buckets TO lite_runtime; GRANT INSERT,UPDATE ON aitab_lite.documents TO lite_runtime`)
 }
 if(!(await pool.query("SELECT 1 FROM aitab_lite.members WHERE username='local-demo'")).rowCount){
 const password=randomBytes(18).toString('base64url')
 await writeFile(new URL('../.env.account.local',import.meta.url),JSON.stringify({url:config.DDLI_LITE_ORIGIN,username:'local-demo',password},null,2),{flag:'wx',mode:0o600})
 await pool.query('INSERT INTO aitab_lite.members(id,username,password_hash,nickname) VALUES($1,$2,$3,$4)',['local-demo','local-demo',await bcrypt.hash(password,12),'本地体验账号'])
 }
 const native=new URL('../.local/native/native-delivery.json',import.meta.url)
 try{await access(native)}catch{await cp(fileURLToPath(new URL('../.artifacts/native/render-9lmeOg/delivery',import.meta.url)),fileURLToPath(new URL('../.local/native',import.meta.url)),{recursive:true,errorOnExist:true,force:false})}
 console.log('Persistent local PG18 provisioned; account file .env.account.local; secrets not printed')
}finally{await pool.end()}
