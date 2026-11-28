import {readFile} from 'node:fs/promises';
const config=JSON.parse(await readFile(new URL('../runtime/workers/wrangler.local.jsonc',import.meta.url),'utf8'));
const origin=new URL(config.vars.APP_ORIGIN);
if(origin.protocol!=='http:'||!['127.0.0.1','localhost'].includes(origin.hostname))throw Error('Local health check requires a loopback origin');
const response=await fetch(new URL('/healthz',origin),{signal:AbortSignal.timeout(2000)});
const result=await response.json();
if(!response.ok||result.data?.runtime!=='workers'||result.data.database!==true||result.data.storage!==true)throw Error('Local Workers PostgreSQL or storage is not ready');
