import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

// The retired D1 local smoke depended on routes that no longer exist. Keep this
// entry point as the local deployment check, using the S4-e HTTP acceptance.
const root=fileURLToPath(new URL('../',import.meta.url));
const origin=process.env.AITAB_WORKERS_ORIGIN||'http://127.0.0.1:18287';
const parsed=new URL(origin);
if(parsed.protocol!=='http:'||!['127.0.0.1','localhost'].includes(parsed.hostname))throw Error('Local verification only');
const result=spawnSync(process.execPath,[path.join(root,'tools/s4e-acceptance.mjs')],{
 cwd:root,
 env:{...process.env,AITAB_WORKERS_ORIGIN:origin},
 stdio:'inherit',
});
if(result.error)throw result.error;
if(result.status!==0)process.exit(result.status||1);
