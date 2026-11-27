import {spawnSync,spawn} from 'node:child_process';
import path from 'node:path';
import {readFileSync} from 'node:fs';
const root='/work',cli=path.join(root,'source/workers/node_modules/wrangler/bin/wrangler.js'),config='runtime/workers/wrangler.local.jsonc',persist='runtime/workers/state';
const env={...process.env,WRANGLER_SEND_METRICS:'false',CI:'true'};
for(const args of [
 ['d1','migrations','apply','DB','--local','--config',config,'--persist-to',persist],
 ['d1','execute','DB','--local','--config',config,'--persist-to',persist,'--file','artifacts/workers/seed.sql'],
 ['d1','execute','DB','--local','--config',config,'--persist-to',persist,'--file','runtime/workers/bootstrap.sql'],
]){const r=spawnSync(process.execPath,[cli,...args],{cwd:root,env,stdio:['ignore','ignore','inherit']});if(r.status!==0)process.exit(r.status||1);console.log(JSON.stringify({localDatabaseOperation:args[1],completed:true}));}
const largeAssets=JSON.parse(readFileSync(path.join(root,'artifacts/workers/large-assets.json'),'utf8'));
for(const asset of Object.values(largeAssets)){
 const r=spawnSync(process.execPath,[cli,'r2','object','put','ddli-public/'+asset.key,'--local','--config',config,'--persist-to',persist,'--file','artifacts/workers/'+asset.file,'--ct',asset.type,'--cc','public,max-age=3600'],{cwd:root,env,stdio:['ignore','ignore','inherit']});if(r.status!==0)process.exit(r.status||1);
}
const child=spawn(process.execPath,[cli,'dev','--config',config,'--ip','0.0.0.0','--port',process.env.AITAB_WORKERS_PORT||'8787','--persist-to',persist],{cwd:root,env,stdio:'inherit'});
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>child.kill(signal));
child.once('exit',code=>process.exit(code||0));
