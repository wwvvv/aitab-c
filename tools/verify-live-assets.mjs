// Read-only, fixed loopback verification. No credentials or database access.
import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {buildItab2331Assets,isItab2331PublicAsset} from '../source/webos/ddli-lite/src/itab-2331.mjs';
import {loadIconMirror} from '../source/webos/ddli-lite/src/itab-icons.mjs';
const args=process.argv.slice(2);
assert.ok(args.length===0||(args.length===1&&args[0]==='--history'),'Usage: node tools/verify-live-assets.mjs [--history]');
const history=args[0]==='--history';
const root=new URL('../',import.meta.url),origin=history?'http://127.0.0.1:18149':'http://127.0.0.1:18148';
const reportName=history?'live-assets-history.json':'live-assets-current.json';
const inventory=JSON.parse(await readFile(new URL('artifacts/itab-2.3.31/original-inventory.json',root),'utf8'));
const built=await buildItab2331Assets({directory:fileURLToPath(new URL('source/vendor/itab-2.3.31',root)),inventory});
// 18149 serves the same verified package with mirrored icon addresses substituted in memory.
const assets=history?(await loadIconMirror(fileURLToPath(new URL('artifacts/itab-icons',root)),origin)).rewriteAssets(built):built;
const publicAssets=[...assets].filter(([name])=>isItab2331PublicAsset(name));
const results=[];
for(const [name,expected] of [['/',assets.get('/newtab.html')],...publicAssets]){
  const response=await fetch(origin+name,{redirect:'error',signal:AbortSignal.timeout(10000)});
  assert.equal(response.status,200,name);
  assert.equal(response.headers.get('cache-control'),'no-store',name);
  assert.equal(response.headers.get('x-content-type-options'),'nosniff',name);
  const actual=Buffer.from(await response.arrayBuffer());
  assert.deepEqual(actual,expected,name+' differs from current source');
  results.push({path:name,bytes:actual.length,sha256:createHash('sha256').update(actual).digest('hex')});
}
const privatePaths=[...assets.keys()].filter(name=>!isItab2331PublicAsset(name));
for(const name of privatePaths){
  const response=await fetch(origin+name,{redirect:'error',signal:AbortSignal.timeout(10000)});
  assert.equal(response.status,404,name+' must not be public');
  await response.arrayBuffer();
}
for(const name of ['/','/ddli.cn/session-client.mjs']){
  const response=await fetch(origin+name,{method:'HEAD',redirect:'error',signal:AbortSignal.timeout(10000)});
  assert.equal(response.status,200);assert.equal((await response.arrayBuffer()).byteLength,0);
}
const report={timestamp:new Date().toISOString(),origin,originalFiles:inventory.files.length,publicAssets:publicAssets.length,rootAliasMatches:true,privatePaths,headChecked:['/','/ddli.cn/session-client.mjs'],results,scope:'HTTP asset bytes and headers only; not browser behavior, API synchronization, or cloud deployment'};
await writeFile(new URL('artifacts/itab-2.3.31/'+reportName,root),JSON.stringify(report,null,2));
console.log({origin,originalFiles:report.originalFiles,publicAssets:report.publicAssets,rootAliasMatches:true,privatePathsRejected:privatePaths.length});
