// Enumerate literal runtime API routes from the production router and generated
// service routes from runtime-services; probe real loopback Worker responses only.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {createRuntimeServices} from '../source/workers/src/pg/runtime-services.mjs';

const origin=process.env.AITAB_RUNTIME_TEST_ORIGIN;
if(!/^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/.test(origin||''))throw Error('Dedicated loopback Worker required');
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const router=await readFile(path.join(root,'source/workers/src/pg/router.mjs'),'utf8');
const paths=[...router.matchAll(/\['(GET|POST)',\s*'(\/api\/v1\/runtime\/[^']+)'/g)].map(([,method,url])=>({method,url}));
paths.push(...createRuntimeServices().map(([method,url])=>({method,url})));
const unique=new Map(paths.map(route=>[`${route.method} ${route.url}`,route]));
assert.equal(unique.size,paths.length,'runtime route list must not contain duplicates');
assert.ok(unique.size>=15,'expected static and generated runtime API routes');
for(const {method,url} of unique.values()){
 const path=url.replace(/:[^/]+/g,'no-store-probe');
 const response=await fetch(origin+path,{method,headers:{Origin:origin,...(method==='POST'?{'Content-Type':'application/json'}:{})},...(method==='POST'?{body:'{}'}:{}),redirect:'error'});
 assert.notEqual(response.status,404,`${method} ${path} must match a declared runtime route`);
 assert.equal(response.headers.get('cache-control'),'no-store',`${method} ${path}`);
 await response.arrayBuffer();
}
console.log(`PASS: ${unique.size} source-enumerated runtime API routes return Cache-Control: no-store on loopback.`);
