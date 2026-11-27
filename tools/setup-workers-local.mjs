import {readFile,writeFile,mkdir,stat} from 'node:fs/promises';
import {randomBytes,randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {parseArgs} from 'node:util';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const require=createRequire(new URL('../source/workers/package.json',import.meta.url)),bcrypt=require('bcryptjs');
const root=new URL('../',import.meta.url),rootPath=fileURLToPath(root);
const {values}=parseArgs({options:{'runtime-dir':{type:'string',default:'runtime/workers'},origin:{type:'string'},'p1-isolated':{type:'boolean'}}});
const directory=path.resolve(rootPath,values['runtime-dir']),relative=path.relative(path.join(rootPath,'runtime'),directory);
if(values['p1-isolated']&&relative==='workers')throw Error('P1 requires a separate runtime directory');
if(!relative||relative.startsWith('..')||path.isAbsolute(relative))throw Error('Local configuration must be inside runtime/');
const privateDir=pathToFileURL(directory+path.sep);
await mkdir(privateDir,{recursive:true});
const exists=async url=>{try{await stat(url);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}};
const configFile=new URL('wrangler.local.jsonc',privateDir),existing=await exists(configFile);
const config=JSON.parse(await readFile(existing?configFile:new URL('source/workers/wrangler.jsonc',root),'utf8'));
const origin=new URL(values.origin||config.vars.APP_ORIGIN);
if(origin.protocol!=='http:'||!['127.0.0.1','localhost'].includes(origin.hostname)||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash)throw Error('A loopback HTTP origin is required');
if(existing&&values.origin&&origin.origin!==config.vars.APP_ORIGIN)throw Error('Existing origin is preserved; use a new runtime directory');
if(values['p1-isolated']&&(origin.hostname!=='127.0.0.1'||existing&&config.vars.P1_ISOLATED!=='1'))throw Error('P1 requires a new isolated 127.0.0.1 configuration');
const port=Number(origin.port||80),relativePath=target=>path.relative(directory,path.join(rootPath,target)).replaceAll('\\','/');
if(!existing){
 config.main=relativePath('source/workers/src/index.mjs');config.assets.directory=relativePath('artifacts/workers/public');config.d1_databases[0].migrations_dir=relativePath('source/workers/migrations');
 config.vars.APP_ORIGIN=origin.origin;
 // The runtime origin is a separate port, never the platform origin. The two-port
 // check fails closed when this key is absent or equal to APP_ORIGIN.
 config.vars.APP_RUNTIME_DOMAIN=`http://127.0.0.1:${port+1}`;
 config.dev={...config.dev,port};
 if(values['p1-isolated'])config.vars.P1_ISOLATED='1';
 // Local desktop tests must start without remote credentials or cloud usage.
 delete config.ai;
 await writeFile(configFile,JSON.stringify(config,null,2)+'\n',{mode:0o600,flag:'wx'});
}
const composeFile=new URL('compose.port.yaml',privateDir);
if(!await exists(composeFile)){
 const name=path.basename(directory),isolated=directory!==path.join(rootPath,'runtime/workers');
 const mount=path.relative(path.join(rootPath,'source/container'),directory).replaceAll('\\','/');
 const compose=`${isolated?'name: '+JSON.stringify('aitab-'+name)+'\n':''}services:\n  web:\n${isolated?'    container_name: '+JSON.stringify('aitab-'+name)+'\n    image: '+JSON.stringify('aitab-workers:'+name)+'\n':''}    ports: !override\n      - "127.0.0.1:${port}:${port}"\n    volumes:\n      - ${JSON.stringify(mount+':/work/runtime/workers:rw')}\n    environment:\n      AITAB_WORKERS_PORT: "${port}"\n${isolated?'      CLOUDFLARE_API_TOKEN: ""\n':''}`;
 await writeFile(composeFile,compose,{mode:0o600,flag:'wx'});
}
if(!await exists(new URL('.dev.vars',privateDir)))await writeFile(new URL('.dev.vars',privateDir),'CSRF_SECRET="'+randomBytes(32).toString('hex')+'"\n',{mode:0o600,flag:'wx'});
if(!await exists(new URL('bootstrap.sql',privateDir))){
 const id=randomUUID(),hash=await bcrypt.hash('admin123',12),now=Date.now();
 const sql=`INSERT INTO members(id,username,password_hash,nickname,created_at) SELECT '${id}','admin','${hash}','admin',${now} WHERE NOT EXISTS(SELECT 1 FROM members);\nINSERT OR IGNORE INTO administrators(member_id) SELECT id FROM members WHERE id='${id}';\n`;
 await writeFile(new URL('bootstrap.sql',privateDir),sql,{mode:0o600,flag:'wx'});
}
console.log(JSON.stringify({configured:true,localOnly:true,origin:config.vars.APP_ORIGIN,runtimeDirectory:path.relative(rootPath,directory).replaceAll('\\','/'),composeFile:path.relative(rootPath,fileURLToPath(composeFile)).replaceAll('\\','/'),administrator:'admin',credential:'explicit local-development account; not used by cloud configuration'}));
