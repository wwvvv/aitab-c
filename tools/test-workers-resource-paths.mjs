import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const origin=process.env.AITAB_WORKERS_ORIGIN||'http://127.0.0.1:18187';
const base=new URL(origin);
assert.ok(base.protocol==='http:'&&['127.0.0.1','localhost'].includes(base.hostname),'Local verification only');
const get=(url,options={})=>fetch(new URL(url,base),{redirect:'manual',...options});
const old=await get('/__ddli/session-client.mjs?version=1');
assert.equal(old.status,404);
const current=await get('/ddli.cn/session-client.mjs');
assert.equal(current.status,200);
assert.match(current.headers.get('content-type'),/javascript/);
assert.equal((await get('/ddli.cn/not-a-real-asset.invalid')).status,404);
assert.equal((await get('/ddli.cn/analytics/collect',{method:'POST'})).status,204);
assert.equal((await get('/__ddli/analytics/collect',{method:'POST'})).status,404);
const other=new URL('/ddli.cn/session-client.mjs',base);
other.hostname=base.hostname==='localhost'?'127.0.0.1':'localhost';
assert.equal((await get(other)).status,403);
const output=path.resolve(root,process.env.AITAB_WORKERS_OUTPUT||'artifacts/workers');
const large=JSON.parse(await readFile(path.join(output,'large-assets.json'),'utf8'));
for(const url of Object.keys(large).filter(url=>url.startsWith('/ddli.cn/'))){
 const response=await get(url,{method:'HEAD'});
 assert.equal(response.status,200,url);
}
console.log('Workers resource routes passed');
