import {spawnSync,spawn} from 'node:child_process';
import path from 'node:path';
import {readFileSync} from 'node:fs';
import {parseEnv} from 'node:util';
const root='/work',cli=path.join(root,'source/workers/node_modules/wrangler/bin/wrangler.js'),config='runtime/workers/wrangler.local.jsonc',persist='runtime/workers/state';
const env={...process.env,WRANGLER_SEND_METRICS:'false',CI:'true'};
const pgKey='CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE_DIRECT';
if(!env[pgKey])env[pgKey]=parseEnv(readFileSync(path.join(root,'runtime/workers/.dev.vars'),'utf8')).DATABASE_URL_DIRECT;
if(!env[pgKey])throw Error(`Missing ${pgKey}`);
if(!URL.canParse(env[pgKey])||!['aitab-v3-pg','127.0.0.1','localhost','[::1]'].includes(new URL(env[pgKey]).hostname))throw Error('Local Worker requires a local PostgreSQL host');
const largeAssets=JSON.parse(readFileSync(path.join(root,'artifacts/workers/large-assets.json'),'utf8'));
for(const asset of Object.values(largeAssets)){
 const r=spawnSync(process.execPath,[cli,'r2','object','put','ddli-public/'+asset.key,'--local','--config',config,'--persist-to',persist,'--file','artifacts/workers/'+asset.file,'--ct',asset.type,'--cc','public,max-age=3600'],{cwd:root,env,stdio:['ignore','ignore','inherit']});if(r.status!==0)process.exit(r.status||1);
}
const child=spawn(process.execPath,[cli,'dev','--config',config,'--ip','0.0.0.0','--port',process.env.AITAB_WORKERS_PORT||'8787','--persist-to',persist],{cwd:root,env,stdio:'inherit'});
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>child.kill(signal));
child.once('exit',code=>process.exit(code||0));
