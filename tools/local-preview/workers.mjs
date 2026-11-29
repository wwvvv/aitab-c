import {readFile, writeFile, mkdir, chmod} from 'node:fs/promises';
import {spawn, spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import path from 'node:path';

const dir='/work/runtime/local-preview', state=`${dir}/state`, built='/work/artifacts/local-preview-web';
const web='http://localhost:19442', runtime='http://127.0.0.1:19443';
const wr=createRequire(new URL('../../source/workers/package.json',import.meta.url));
const file=port=>`${dir}/wrangler.${port===19442?'local':'runtime'}.jsonc`;
const database=new URL('postgresql://postgres:5432/aitab_local_preview');
database.username='postgres';
database.password=process.env.POSTGRES_PASSWORD || '';
const pg=database.href;
const env={PATH:process.env.PATH,HOME:process.env.HOME,CI:'true',WRANGLER_SEND_METRICS:'false',CLOUDFLARE_CF_FETCH_ENABLED:'false',WRANGLER_LOG_SANITIZE:'true',CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE_DIRECT:pg};
if (!process.env.POSTGRES_PASSWORD || !process.env.CSRF_SECRET) throw Error('Preview secrets missing');
if(process.argv[2]==='prepare') {
  if(process.env.NODE_EXTRA_CA_CERTS&&process.env.NODE_EXTRA_CA_CERTS!==`${dir}/open-tls/cert.pem`)throw Error('NODE_EXTRA_CA_CERTS must match local Open certificate');
await mkdir(`${dir}/open-tls`,{recursive:true,mode:0o700});
try{await Promise.all([readFile(`${dir}/open-tls/key.pem`),readFile(`${dir}/open-tls/cert.pem`)]);}
catch(error){if(error.code!=='ENOENT')throw error;
  const tls=`${dir}/open-tls`,args=['req','-x509','-newkey','rsa:2048','-nodes','-days','365','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1','-keyout',`${tls}/key.pem`,'-out',`${tls}/cert.pem`];
  const result=spawnSync('openssl',args,{stdio:'ignore'});
  if(result.error||result.status!==0)throw Error('Create open-review cert/key in shared volume with host OpenSSL before start');
  await chmod(`${tls}/key.pem`,0o600);await chmod(`${tls}/cert.pem`,0o600);
}
  const defaults=JSON.parse(await readFile('/work/source/workers/wrangler.jsonc','utf8'));
  for(const [port,origin] of [[19442,web],[19443,runtime]]) {
    const cfg={name:`aitab-local-preview-${port}`,main:'/work/tools/local-preview/entry.mjs',compatibility_date:'2026-11-13',compatibility_flags:['nodejs_compat'],workers_dev:false,preview_urls:false,
      assets:{directory:`${built}/public`,binding:'ASSETS',html_handling:'none',run_worker_first:true},
      hyperdrive:[{binding:'HYPERDRIVE_DIRECT',id:'00000000000000000000000000000001',localConnectionString:pg,remote:false}],
      r2_buckets:[{binding:'PUBLIC_FILES',bucket_name:'ddli-public',remote:false},{binding:'PRIVATE_FILES',bucket_name:'ddli-private',remote:false}],
      ratelimits:[{name:'RUNTIME_RATE_LIMITER',namespace_id:'1',simple:{limit:1500,period:10}},{name:'PUBLIC_PROXY_LIMITER',namespace_id:'2',simple:defaults.ratelimits.find(binding=>binding.name==='PUBLIC_PROXY_LIMITER').simple}],
      vars:{PUBLIC_PROXY:defaults.vars.PUBLIC_PROXY,APP_ORIGIN:web,APP_RUNTIME_DOMAIN:runtime,OPEN_REVIEW_ORIGIN:'http://open.localhost:19444',PREVIEW_LISTENER_ORIGIN:origin,CORS_USER_ORIGINS:[web],CORS_ADMIN_ORIGINS:['http://open.localhost:19444']}};
    await writeFile(file(port),JSON.stringify(cfg),{mode:0o600});
  }
  await writeFile(`${dir}/.dev.vars`,`CSRF_SECRET=${JSON.stringify(process.env.CSRF_SECRET)}\n`,{mode:0o600});
  const proxy=await wr('wrangler').getPlatformProxy({configPath:file(19442),persist:{path:`${state}/v3`},remoteBindings:false});
  try {
    for(const obj of Object.values(JSON.parse(await readFile(`${built}/large-assets.json`)))) {
      if(!await proxy.env.PUBLIC_FILES.head(obj.key)) await proxy.env.PUBLIC_FILES.put(obj.key,await readFile(`${built}/${obj.file}`),{httpMetadata:{contentType:obj.type,cacheControl:'public,max-age=3600'}});
    }
  } finally {await proxy.dispose();}
} else {
  const cli=path.join(path.dirname(wr.resolve('wrangler/package.json')),'bin/wrangler.js');
  const children=[19442,19443].map((port,i)=>spawn(process.execPath,[cli,'dev','--local','--config',file(port),'--ip','0.0.0.0','--port',String(port),'--inspector-port',String(19229+i),'--persist-to',state,'--log-level','warn'],{cwd:dir,env,stdio:'inherit'}));
  let closing=false;
  function stop(){if(closing)return;closing=true;for(const c of children)c.kill('SIGTERM');}
  process.once('SIGTERM',stop);process.once('SIGINT',stop);
  for(const c of children)c.once('exit',code=>{if(!closing){process.exitCode=code||1;stop();}});
}
