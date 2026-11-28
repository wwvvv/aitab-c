import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {mkdirSync} from 'node:fs';
const requireWorker=createRequire(new URL('../source/workers/package.json',import.meta.url));
const {Miniflare,convertV4MiniflareOptions}=createRequire(requireWorker.resolve('wrangler/package.json'))('miniflare');
const {build}=requireWorker('esbuild');
const root=fileURLToPath(new URL('../source/workers/src/runtime/',import.meta.url));
const dir=fileURLToPath(new URL('../artifacts/s6-test-cache/',import.meta.url));mkdirSync(dir,{recursive:true});process.chdir(dir);
const code=await build({stdin:{contents:`import {runtimeResponse,injectPackageSdk} from './response.mjs';import {sdkScript} from './sdk.mjs';export default {fetch(r){const host='https://web.aitab.test';return runtimeResponse(r,{APP_ORIGIN:host,APP_RUNTIME_DOMAIN:'https://app.aitab.test'},async path=>path==='/__aitab/sdk.v1.js'?{type:'application/javascript',body:sdkScript(host)}:injectPackageSdk({entry:true,type:'text/html',body:path.startsWith('/head/')?'<html><head><title>Head</title></head></html>':'<title>No explicit head</title><script src="main.js"></script>'}));}}`,resolveDir:root},bundle:true,write:false,format:'esm',platform:'browser'});
const mf=new Miniflare(convertV4MiniflareOptions({workers:[{name:'html-test',modules:true,script:code.outputFiles[0].text,compatibilityDate:'2026-11-13'}],host:'127.0.0.1',port:0}));
try {
  for(const path of ['/head/','/implicit/']){
    const response=await mf.dispatchFetch('https://app.aitab.test'+path,{headers:{'Sec-Fetch-Dest':'iframe'}});
    assert.equal(response.status,200);const html=await response.text();
    assert.equal(html.split('/__aitab/sdk.v1.js').length,2);assert.ok(html.indexOf('/__aitab/sdk.v1.js')<html.indexOf('<title>'));
    assert.match(response.headers.get('Content-Security-Policy'),/frame-ancestors https:\/\/web\.aitab\.test/);
  }
  const sdk=await mf.dispatchFetch('https://app.aitab.test/__aitab/sdk.v1.js',{headers:{'Sec-Fetch-Dest':'script'}});assert.equal(sdk.status,200);assert.match(sdk.headers.get('Content-Type'),/javascript/);new Function(await sdk.text());
  const direct=await mf.dispatchFetch('https://app.aitab.test/implicit/',{redirect:'manual',headers:{'Sec-Fetch-Dest':'document'}});assert.equal(direct.status,302);
  console.log('workerd: explicit/implicit head load SDK before app; SDK valid classic script; iframe allowed and top-level navigation redirects.');
} finally {await mf.dispose();}
