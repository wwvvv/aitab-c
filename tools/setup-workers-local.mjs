import {readFile,writeFile,mkdir,stat} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {parseArgs} from 'node:util';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const root=new URL('../',import.meta.url),rootPath=fileURLToPath(root);
const {values}=parseArgs({options:{'runtime-dir':{type:'string',default:'runtime/workers'},origin:{type:'string'},'p1-isolated':{type:'boolean'}}});
const directory=path.resolve(rootPath,values['runtime-dir']),relative=path.relative(path.join(rootPath,'runtime'),directory);
if(values['p1-isolated']&&relative==='workers')throw Error('P1 requires a separate runtime directory');
if(!relative||relative.startsWith('..')||path.isAbsolute(relative))throw Error('Local configuration must be inside runtime/');
const privateDir=pathToFileURL(directory+path.sep);
await mkdir(privateDir,{recursive:true});
const exists=async url=>{try{await stat(url);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}};
const configFile=new URL('wrangler.local.jsonc',privateDir),existing=await exists(configFile);
const template=JSON.parse(await readFile(new URL('source/workers/wrangler.jsonc',root),'utf8'));
const config=existing?JSON.parse(await readFile(configFile,'utf8')):template;
const origin=new URL(values.origin||(!existing?'http://127.0.0.1:8787':config.vars.APP_ORIGIN));
if(origin.protocol!=='http:'||!['127.0.0.1','localhost'].includes(origin.hostname)||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash)throw Error('A loopback HTTP origin is required');
if(existing&&values.origin&&origin.origin!==config.vars.APP_ORIGIN)throw Error('Existing origin is preserved; use a new runtime directory');
if(values['p1-isolated']&&(origin.hostname!=='127.0.0.1'||existing&&config.vars.P1_ISOLATED!=='1'))throw Error('P1 requires a new isolated 127.0.0.1 configuration');
const port=Number(origin.port||80),relativePath=target=>path.relative(directory,path.join(rootPath,target)).replaceAll('\\','/');
const RUNTIME_RATE_LIMIT_QPS=150;
const localRateLimit={name:'RUNTIME_RATE_LIMITER',namespace_id:'1',simple:{limit:RUNTIME_RATE_LIMIT_QPS*10,period:10}};
if(!existing){
 config.main=relativePath('source/workers/src/index.mjs');config.assets.directory=relativePath('artifacts/workers/public');
 config.vars.APP_ORIGIN=origin.origin;
 config.vars.APP_RUNTIME_DOMAIN=`http://127.0.0.1:${port+1}`;
 config.vars.CORS_USER_ORIGINS=[origin.origin];
 config.vars.CORS_ADMIN_ORIGINS=[`http://127.0.0.1:${port+2}`];
 if(values['p1-isolated'])config.vars.P1_ISOLATED='1';
 delete config.ai;
 delete config.build; // The deploy-time check belongs to the tracked Worker config, not loopback dev.
 config.ratelimits=[localRateLimit];
 await writeFile(configFile,JSON.stringify(config,null,2)+'\n',{mode:0o600,flag:'wx'});
}
if(existing){
 let changed=false;
 if(!config.ratelimits?.some(binding=>binding.name===localRateLimit.name)){config.ratelimits=[...(config.ratelimits||[]),localRateLimit];changed=true;}
 if(Object.hasOwn(config,'d1_databases')){delete config.d1_databases;changed=true;}
 if(!config.hyperdrive?.some(binding=>binding.binding==='HYPERDRIVE_DIRECT')){
  config.hyperdrive=[...(config.hyperdrive||[]),...template.hyperdrive];changed=true;
 }
 if(!Array.isArray(config.vars.CORS_USER_ORIGINS)||config.vars.CORS_USER_ORIGINS.length!==1||config.vars.CORS_USER_ORIGINS[0]!==config.vars.APP_ORIGIN){config.vars.CORS_USER_ORIGINS=[config.vars.APP_ORIGIN];changed=true;}
 const adminOrigin=`http://127.0.0.1:${Number(new URL(config.vars.APP_ORIGIN).port||80)+2}`;
 if(!Array.isArray(config.vars.CORS_ADMIN_ORIGINS)||config.vars.CORS_ADMIN_ORIGINS.length!==1||config.vars.CORS_ADMIN_ORIGINS[0]!==adminOrigin){config.vars.CORS_ADMIN_ORIGINS=[adminOrigin];changed=true;}
 if(changed)await writeFile(configFile,JSON.stringify(config,null,2)+'\n',{mode:0o600});
}
const composeFile=new URL('compose.port.yaml',privateDir);
if(!await exists(composeFile)){
 const name=path.basename(directory),isolated=directory!==path.join(rootPath,'runtime/workers');
 const mount=path.relative(path.join(rootPath,'source/container'),directory).replaceAll('\\','/');
 const compose=`${isolated?'name: '+JSON.stringify('aitab-'+name)+'\n':''}services:\n  web:\n${isolated?'    container_name: '+JSON.stringify('aitab-'+name)+'\n    image: '+JSON.stringify('aitab-workers:'+name)+'\n':''}    ports: !override\n      - "127.0.0.1:${port}:${port}"\n    volumes:\n      - ${JSON.stringify(mount+':/work/runtime/workers:rw')}\n    environment:\n      AITAB_WORKERS_PORT: "${port}"\n${isolated?'      CLOUDFLARE_API_TOKEN: ""\n':''}`;
 await writeFile(composeFile,compose,{mode:0o600,flag:'wx'});
}
if(!await exists(new URL('.dev.vars',privateDir)))await writeFile(new URL('.dev.vars',privateDir),'CSRF_SECRET="'+randomBytes(32).toString('hex')+'"\n',{mode:0o600,flag:'wx'});
console.log(JSON.stringify({configured:true,localOnly:true,origin:config.vars.APP_ORIGIN,runtimeDirectory:path.relative(rootPath,directory).replaceAll('\\','/'),composeFile:path.relative(rootPath,fileURLToPath(composeFile)).replaceAll('\\','/'),credential:'local PostgreSQL connection supplied through .dev.vars'}));
