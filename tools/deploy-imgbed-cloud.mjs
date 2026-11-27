import {mkdir,readFile,writeFile,stat} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const required=key=>{const value=process.env[key]?.trim();if(!value){console.error('missing '+key);process.exit(1);}return value;};
const account=required('CLOUDFLARE_ACCOUNT_ID');
const name='aitab-imgbed',origin='https://cloud.aitab.de';
const token=required('CLOUDFLARE_API_TOKEN');
const privateDir=path.join(root,'runtime/imgbed-cloud'),out=path.join(root,'artifacts/imgbed');
await stat(path.join(out,'worker/index.js'));
await mkdir(privateDir,{recursive:true});
const exists=async p=>{try{await stat(p);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}};
async function api(resource,{method='GET',body}={}){
 const response=await fetch('https://api.cloudflare.com/client/v4/accounts/'+account+'/'+resource,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(60000)});
 const value=await response.json();
 if(!response.ok||value.success===false)throw Error('Cloudflare '+resource.split('?')[0]+' HTTP '+response.status+' codes '+JSON.stringify(value.errors?.map(e=>e.code)));
 return value.result;
}
const credentialsPath=path.join(privateDir,'credentials.json');
let credentials;
if(await exists(credentialsPath))credentials=JSON.parse(await readFile(credentialsPath,'utf8'));
else{credentials={origin,username:'admin',password:randomBytes(24).toString('base64url'),authCode:randomBytes(32).toString('base64url'),aiConfigSecret:randomBytes(32).toString('base64url')};await writeFile(credentialsPath,JSON.stringify(credentials,null,2)+'\n',{flag:'wx',mode:0o600});}
if(credentials.origin==='https://aitab-imgbed.os-063.workers.dev'){
 credentials.origin=origin;
 await writeFile(credentialsPath,JSON.stringify(credentials,null,2)+'\n',{mode:0o600});
}
if(credentials.origin!==origin||credentials.password?.length<16||credentials.authCode?.length<16||credentials.aiConfigSecret?.length<32)throw Error('Invalid existing private credentials');
if(!credentials.controlToken){
 credentials.controlToken=randomBytes(32).toString('base64url');
 await writeFile(credentialsPath,JSON.stringify(credentials,null,2)+'\n',{mode:0o600});
}
if(!/^[A-Za-z0-9_-]{43}$/.test(credentials.controlToken))throw Error('Invalid private management credential');
const statePath=path.join(privateDir,'deployment.json');
let state=await exists(statePath)?JSON.parse(await readFile(statePath,'utf8')):null;
if(!state){
 const databases=await api('d1/database?per_page=100');
 if(databases.some(db=>db.name===name))throw Error('Untracked database already exists; refusing to adopt');
 const database=await api('d1/database',{method:'POST',body:{name}});
 state={name,account,databaseId:database.uuid,origin,version:'v2.7.8',deployed:false};
 await writeFile(statePath,JSON.stringify(state,null,2)+'\n',{flag:'wx',mode:0o600});
}
if(state.account!==account||state.name!==name)throw Error('Unexpected deployment ownership');
const config={name,account_id:account,main:'../../source/apps/imgbed/worker.mjs',compatibility_date:'2026-11-13',compatibility_flags:['nodejs_compat','global_fetch_strictly_public'],workers_dev:true,preview_urls:false,routes:[{pattern:new URL(origin).hostname,custom_domain:true}],assets:{directory:'../../artifacts/imgbed/public',binding:'ASSETS',not_found_handling:'single-page-application',run_worker_first:true},d1_databases:[{binding:'img_d1',database_name:name,database_id:state.databaseId}],vars:{CUSTOM_DOMAIN:origin},observability:{enabled:false}};
const configPath=path.join(privateDir,'wrangler.jsonc');
await writeFile(configPath,JSON.stringify(config,null,2)+'\n',{mode:0o600});
const secretsPath=path.join(privateDir,'secrets.json');
await writeFile(secretsPath,JSON.stringify({BASIC_USER:credentials.username,BASIC_PASS:credentials.password,AUTH_CODE:credentials.authCode,AI_CONFIG_SECRET:credentials.aiConfigSecret,AITAB_CONTROL_TOKEN:credentials.controlToken},null,2)+'\n',{mode:0o600});
if(!state.initialized){
 const {getSecurityConfig}=await import('../source/apps/imgbed/functions/api/manage/sysConfig/security.js');
 const {hashPassword}=await import('../source/apps/imgbed/functions/utils/auth/passwordHash.js');
 const {getUploadConfig}=await import('../source/apps/imgbed/functions/api/manage/sysConfig/upload.js');
 const {getPageConfig}=await import('../source/apps/imgbed/functions/api/manage/sysConfig/page.js');
 const emptyDb={get:async()=>null},env={BASIC_USER:credentials.username,BASIC_PASS:credentials.password,AUTH_CODE:credentials.authCode};
 const security=await getSecurityConfig(emptyDb,env);
 security.auth.admin.adminPassword=await hashPassword(credentials.password);
 security.auth.user.authCode=await hashPassword(credentials.authCode);
 Object.assign(security.access,{sessionSecure:true,adminSessionMaxAge:1,userSessionMaxAge:14});
 const upload=await getUploadConfig(emptyDb,{}),page=await getPageConfig(emptyDb,{});
 for(const item of page.config){if(['siteTitle','ownerName'].includes(item.id))item.value='AiTab 图床';if(item.id==='defaultLanguage')item.value='zh-CN';if(item.id==='wallpaperEnabled')item.value=false;if(item.id==='announcement')item.value='';}
 const queries=[{sql:await readFile(path.join(root,'source/apps/imgbed/database/init.sql'),'utf8')}];
 for(const [key,value] of [['security',security],['upload',upload],['page',page],['others',{telemetry:{enabled:false}}]])queries.push({sql:'INSERT OR IGNORE INTO settings(key,value,category) VALUES(?,?,?)',params:['manage@sysConfig@'+key,JSON.stringify(value),key]});
 const result=await api('d1/database/'+state.databaseId+'/query',{method:'POST',body:{batch:queries}});
 if(result.some(item=>item.success===false))throw Error('ImgBed database initialization failed');
 state.initialized=true;await writeFile(statePath,JSON.stringify(state,null,2)+'\n',{mode:0o600});
}
const cli=path.join(root,'source/workers/node_modules/wrangler/bin/wrangler.js');
const deployed=spawnSync(process.execPath,[cli,'deploy','--config',configPath,'--secrets-file',secretsPath,'--outdir',path.join(out,'bundle')],{cwd:root,env:{...process.env,CLOUDFLARE_API_TOKEN:token,WRANGLER_SEND_METRICS:'false',CI:'true'},stdio:'inherit',timeout:300000});
if(deployed.status!==0)throw Error('ImgBed deployment failed; private deployment state retained');
state.origin=origin;state.deployed=true;state.deployedAt=new Date().toISOString();await writeFile(statePath,JSON.stringify(state,null,2)+'\n',{mode:0o600});
console.log(JSON.stringify({deployed:true,origin,name,databaseId:state.databaseId,r2Fallback:false,credentials:'runtime/imgbed-cloud/credentials.json'}));
