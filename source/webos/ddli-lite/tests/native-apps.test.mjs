import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {nativeApps,nativeAppFiles,nativeAppRegistryPaths,adaptNativeAppRegistry,validateNativeApps} from '../src/itab-2331-native-apps.mjs';
import {readFile} from 'node:fs/promises';

test('app center serves its shared iframe policy to browser imports',()=>{
 const app=nativeApps.find(entry=>entry.id==='appcenter');
 assert.ok(nativeAppFiles(app).some(([url])=>url==='/ddli.cn/external-iframe-components.mjs'));
});

test('registration rejects duplicate app identities and already registered keys instead of replacing factories',async()=>{
 assert.throws(()=>validateNativeApps([nativeApps[0],nativeApps[0]]),/NATIVE_APP_INVALID/);
 for(const path of nativeAppRegistryPaths){
  const original=await readFile(new URL('../../../vendor/itab-2.3.31'+path,import.meta.url));
  const registered=adaptNativeAppRegistry(path,original);
  assert.throws(()=>adaptNativeAppRegistry(path,registered),/NATIVE_APP_REGISTRY_COLLISION/);
  assert.throws(()=>adaptNativeAppRegistry(path,Buffer.from('changed')),/NATIVE_APP_REGISTRY_CHANGED/);
 }
});

test('served guest reader imports resolve at browser URLs and preserve anonymous session behavior',()=>{
 const result=spawnSync(process.execPath,['--experimental-vm-modules','--input-type=module'],{encoding:'utf8',timeout:30000,input:`
 import assert from 'node:assert/strict';
 import {SourceTextModule} from 'node:vm';
 import {readFile} from 'node:fs/promises';
 import {fileURLToPath} from 'node:url';
 import {loadItab2331} from ${JSON.stringify(new URL('../src/itab-2331.mjs',import.meta.url).href)};
 const root=new URL(${JSON.stringify(new URL('../../../../',import.meta.url).href)});
 const origin='http://127.0.0.1:18139';
 const inventory=JSON.parse(await readFile(new URL('artifacts/itab-2.3.31/original-inventory.json',root)));
 const handler=await loadItab2331({directory:fileURLToPath(new URL('source/vendor/itab-2.3.31',root)),inventory,origin});
 const modules=new Map();
 async function moduleFor(url){
  if(modules.has(url))return modules.get(url);
  const response=handler(new Request(url));
  assert.equal(response.status,200,url);
  assert.match(response.headers.get('content-type'),/javascript/,url);
  const module=new SourceTextModule(await response.text(),{identifier:url});
  modules.set(url,module);
  return module;
 }
 const module=await moduleFor(origin+'/ddli.cn/apps/reader/reader-api.mjs');
 await module.link((specifier,parent)=>moduleFor(new URL(specifier,parent.identifier).href));
 await module.evaluate();
 const api=module.namespace.createReaderApi({fetchImpl:async()=>Response.json({code:401},{status:401})});
 assert.equal(await api.session(),null);
 assert.equal(api.isGuest,true);
 `});
 assert.equal(result.status,0,result.stderr||result.stdout);
});
