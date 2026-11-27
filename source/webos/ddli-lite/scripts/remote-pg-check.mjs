import {lookup} from 'node:dns/promises'
import {isIP} from 'node:net'
import pg from 'pg'
import {buildConfig,CONFIG_KEYS,isLoopback} from '../src/config.mjs'
import {API_CONFIG_KEYS} from '../src/deployment-config.mjs'
const fail=code=>{throw Object.assign(Error(code),{preflightCode:code})}
export function publicAddress(ip){
 if(isIP(ip)===4){const [a,b]=ip.split('.').map(Number);return !(a===0||a===10||a===127||a>=224||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&b===168||a===100&&b>=64&&b<=127||a===198&&(b===18||b===19))}
 // Only global unicast IPv6; mapped/private/link-local addresses fail closed.
 return isIP(ip)===6&&/^[23][0-9a-f]{3}:/i.test(ip)
}
export function validateRemoteConfig(env,local={}){
 if(!env||typeof env!=='object'||Array.isArray(env))fail('INVALID_CONFIG')
 const keys=env.DDLI_LITE_MODE==='api'?API_CONFIG_KEYS:CONFIG_KEYS
 if(Object.keys(env).some(k=>!keys.includes(k)))fail('UNKNOWN_CONFIG_KEY')
 if(!['api','makers'].includes(env.DDLI_LITE_MODE))fail('API_OR_LEGACY_MAKERS_MODE_REQUIRED')
 if(Object.values(env).some(v=>typeof v!=='string'||/REPLACE|example\.invalid/.test(v)))fail('PLACEHOLDER_CONFIG')
 const config=buildConfig(env),db=config.poolOptions
 if(['ddli_lite_local','ddli_lite_fixture'].includes(db.database)||['postgres','root'].includes(db.user))fail('DEDICATED_RUNTIME_DATABASE_REQUIRED')
 const host=db.host.toLowerCase()
 if(config.mode==='api'){if(!isLoopback(host))fail('API_LOOPBACK_DATABASE_REQUIRED')}
 else if(host==='localhost'||host.endsWith('.localhost')||host.endsWith('.local')||isIP(host)&&!publicAddress(host))fail('PUBLIC_DATABASE_HOST_REQUIRED')
 if(env.DDLI_LITE_DATABASE_URL===local.DDLI_LITE_DATABASE_URL||env.DDLI_LITE_CSRF_SECRET===local.DDLI_LITE_CSRF_SECRET)fail('LOCAL_SECRET_REUSE')
 if(local.DDLI_LITE_DATABASE_URL&&decodeURIComponent(new URL(local.DDLI_LITE_DATABASE_URL).password)===db.password)fail('LOCAL_SECRET_REUSE')
 return config
}

export const currentSchemaTables=Object.freeze(['schema_version','members','sessions','login_buckets','documents','administrators','site_settings','notes_state','notes_v2','notes_receipts','history_snapshots','history_receipts','public_websites','public_wallpapers','public_widgets','ai_accounts','ai_conversations','ai_runs'])
const currentColumnShapes={
 notes_state:'owner_id,enabled,cursor,legacy_snapshot',notes_v2:'owner_id,note_id,cursor,document',
 notes_receipts:'owner_id,device_id,note_id,client_seq,request_hash,action,result',
 history_snapshots:'owner_id,id,ordinal,label,reason,created_at,snapshot',
 history_receipts:'owner_id,request_id,request_hash,action,result,created_at',
 site_settings:'singleton,registration_open,default_desktop,revision,site_basics',
 public_websites:'id,name,url,icon,category,categories,background_color,description,sort_order,published',
 public_wallpapers:'id,name,raw,thumb,categories,published,latest_rank,hot_rank,first_published_at',
 public_widgets:'id,original,name,description,icon,categories,sort_order,published,recommended,review_note,requires_login,tier',
 ai_accounts:'owner_id,token_limit,used,reserved',
 ai_conversations:'id,owner_id,component,created_at',
 ai_runs:'id,owner_id,conversation_id,component,request_hash,model,status,reserved_tokens,input_tokens,output_tokens,settlement_token_hash,created_at,lease_until,settled_at',
}
function currentPrivilegeQuery(){
 const table=(name,privilege)=>"has_table_privilege(current_user,'aitab_lite."+name+"','"+privilege+"')"
 const column=(name,field,privilege='UPDATE')=>"has_column_privilege(current_user,'aitab_lite."+name+"','"+field+"','"+privilege+"')"
 const insert=['members','sessions','login_buckets','documents','notes_state','notes_v2','notes_receipts','history_snapshots','history_receipts','public_websites','public_wallpapers','public_widgets','ai_conversations','ai_runs']
 const update=['login_buckets','documents','site_settings','notes_state','notes_v2','public_websites','public_wallpapers','public_widgets']
 const removals=['login_buckets','history_snapshots']
 const required=[...currentSchemaTables.map(name=>table(name,'SELECT')),...insert.map(name=>table(name,'INSERT')),...update.map(name=>table(name,'UPDATE')),...removals.map(name=>table(name,'DELETE')),column('members','disabled'),column('members','password_hash'),column('sessions','revoked'),column('ai_accounts','owner_id','INSERT'),...['used','reserved'].map(name=>column('ai_accounts',name)),...['status','input_tokens','output_tokens','settled_at'].map(name=>column('ai_runs',name))]
 const unsafe=[...currentSchemaTables.map(name=>table(name,'TRUNCATE')),...currentSchemaTables.filter(name=>!removals.includes(name)).map(name=>table(name,'DELETE')),table('administrators','INSERT'),table('administrators','UPDATE'),column('sessions','expires_at'),column('sessions','token_hash'),column('members','id'),column('members','username'),column('sessions','member_id'),column('administrators','member_id'),table('schema_version','INSERT'),column('schema_version','version'),column('ai_accounts','token_limit'),column('ai_accounts','token_limit','INSERT'),column('ai_runs','settlement_token_hash'),table('ai_conversations','UPDATE')]
 return "SELECT has_schema_privilege(current_user,'aitab_lite','CREATE') AS ddl,("+unsafe.join(' OR ')+") AS unsafe,("+required.join(' AND ')+") AS required"
}

export async function preflight(env,{Client=pg.Client,resolve=lookup,local={},databaseOnly=false}={}){
 let client,transaction=false
 const checks=[]
 try{
  const config=validateRemoteConfig(databaseOnly?{...env,DDLI_LITE_ORIGIN:'https://pg-preflight.invalid'}:env,local);checks.push('configuration')
  if(config.mode==='api')checks.push('apiLoopbackDatabase')
  else{
   const addresses=await resolve(config.poolOptions.host,{all:true})
   if(!addresses.length||addresses.some(x=>!publicAddress(x.address)))fail('NON_PUBLIC_DNS_ADDRESS')
   checks.push('legacyPublicDns')
  }
  client=new Client({...config.poolOptions,options:'-c default_transaction_read_only=on',application_name:'ddli-readonly-preflight'})
  await client.connect();checks.push('tlsConnection')
  await client.query('BEGIN READ ONLY');transaction=true
  const facts=(await client.query(`SELECT current_setting('server_version_num')::int AS version,
   current_setting('transaction_read_only') AS readonly,
   (SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()) AS tls,
   (SELECT rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls FROM pg_roles WHERE rolname=current_user) AS elevated,
   has_database_privilege(current_user,current_database(),'CREATE') AS create_db_objects`)).rows[0]
  if(Math.floor(facts.version/10000)!==18)fail('PG18_REQUIRED')
  if(facts.readonly!=='on'||facts.tls!==true)fail('TLS_READONLY_REQUIRED')
  if(facts.elevated||facts.create_db_objects)fail('RUNTIME_ROLE_TOO_POWERFUL')
  checks.push('pg18','verifiedTls','readonly','restrictedRole')
  const required=config.mode==='api'?currentSchemaTables:['schema_version','members','sessions','login_buckets','documents']
  for(const name of required){if(!(await client.query('SELECT to_regclass($1) AS relation',['aitab_lite.'+name])).rows[0].relation)fail('SCHEMA_NOT_PROVISIONED')}
  if((await client.query('SELECT version FROM aitab_lite.schema_version')).rows.map(x=>x.version).join(',')!=='2')fail('SCHEMA_VERSION_MISMATCH')
  if(config.mode==='api'){
   for(const [table,columns] of Object.entries(currentColumnShapes))await client.query('SELECT '+columns+' FROM aitab_lite.'+table+' LIMIT 0')
   const privileges=(await client.query(currentPrivilegeQuery())).rows[0]
   if(privileges.ddl||privileges.unsafe||!privileges.required)fail('RUNTIME_PRIVILEGES_MISMATCH')
   checks.push('currentTablesAndColumns','currentRuntimePrivileges')
  }else{
   const privileges=(await client.query(`SELECT
    has_schema_privilege(current_user,'aitab_lite','CREATE') AS ddl,
    has_column_privilege(current_user,'aitab_lite.members','password_hash','UPDATE') OR has_column_privilege(current_user,'aitab_lite.sessions','expires_at','UPDATE') OR has_table_privilege(current_user,'aitab_lite.documents','DELETE') OR has_table_privilege(current_user,'aitab_lite.documents','TRUNCATE') AS unsafe,
    has_table_privilege(current_user,'aitab_lite.members','SELECT') AND has_column_privilege(current_user,'aitab_lite.members','disabled','UPDATE') AND has_table_privilege(current_user,'aitab_lite.sessions','SELECT') AND has_table_privilege(current_user,'aitab_lite.sessions','INSERT') AND has_column_privilege(current_user,'aitab_lite.sessions','revoked','UPDATE') AND has_table_privilege(current_user,'aitab_lite.login_buckets','SELECT') AND has_table_privilege(current_user,'aitab_lite.login_buckets','INSERT') AND has_table_privilege(current_user,'aitab_lite.login_buckets','UPDATE') AND has_table_privilege(current_user,'aitab_lite.login_buckets','DELETE') AND has_table_privilege(current_user,'aitab_lite.documents','SELECT') AND has_table_privilege(current_user,'aitab_lite.documents','INSERT') AND has_table_privilege(current_user,'aitab_lite.documents','UPDATE') AS required`)).rows[0]
   if(privileges.ddl||privileges.unsafe||!privileges.required)fail('RUNTIME_PRIVILEGES_MISMATCH')
   checks.push('schema2','legacyRequiredPrivileges')
  }
  return {passed:true,checks,applicationOriginChecked:!databaseOnly,writesPerformed:false,cloudReachabilityVerified:false,cloudDeployed:false}
 }catch(e){return {passed:false,checks,reason:e.preflightCode||'CONNECTION_OR_SCHEMA_CHECK_FAILED',applicationOriginChecked:!databaseOnly,writesPerformed:false,cloudReachabilityVerified:false,cloudDeployed:false}}
 finally{if(client){if(transaction)await client.query('ROLLBACK').catch(()=>{});await client.end().catch(()=>{})}}
}
