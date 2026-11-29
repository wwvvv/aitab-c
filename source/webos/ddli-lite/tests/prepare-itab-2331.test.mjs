import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {prepareItab2331} from '../../../../tools/prepare-itab-2331.mjs';
import {buildItab2331Assets,isItab2331PublicAsset} from '../src/itab-2331.mjs';
import {fileURLToPath} from 'node:url';
import {nativeIconComponents} from '../src/app-icons.mjs';
import {appCoverUrl} from '../src/app-cover-art.mjs';
import {tempDirectory} from './temp-directory.mjs';
const root=new URL('../../../../',import.meta.url);
test('real 2.3.31 export closes over runtime bytes, excludes private routes and refuses overwrite',async t=>{
  const outputParent=await tempDirectory(t,'native-2331-test-');
  const name='native-2331-test-'+randomUUID();
  const result=await prepareItab2331(name,{outputParent});
  const inventory=JSON.parse(await readFile(new URL('artifacts/itab-2.3.31/original-inventory.json',root),'utf8'));
  const assets=await buildItab2331Assets({directory:fileURLToPath(new URL('source/vendor/itab-2.3.31',root)),inventory});
  for(const url of ['/chunks/app-BFeJIycl.js','/chunks/recordingBar-VEGyB64p.js','/ddli.cn/app-login-gate.mjs','/ddli.cn/app-center-content.mjs']){
    const source=assets.get(url).toString();
    assert.ok(source.includes('__aitab_is_new_window_standalone__'),url);
    assert.ok(!source.includes('__itab_is_new_window_standalone__'),url);
  }
  for(let row=1;row<=3;row++)for(let tile=1;tile<=5;tile++){
    const file=`icon-${row}-${tile}.webp`;
    assert.deepEqual(assets.get(`/ddli.cn/aitab-home-widgets/${file}`),await readFile(new URL(`../vendor/itab-home-widgets/${file}`,import.meta.url)));
    assert.equal(assets.has(`/ddli.cn/itab-home-widgets/${file}`),false);
  }
  assert.ok(assets.get('/ddli.cn/app-center-content.mjs').toString().includes('/ddli.cn/aitab-home-widgets/'));
  for(const component of nativeIconComponents){
    const url=appCoverUrl(component);
    assert.equal(url,`/ddli.cn/app-covers/${component}.webp`);
    assert.deepEqual(assets.get(url),await readFile(new URL(`artifacts/native-covers/${component}.webp`,root)));
  }
  assert.equal(appCoverUrl('unknown'),'');
  assert.equal(appCoverUrl('constructor'),'');
  assert.ok(assets.has('/ddli.cn/app-cover-art.mjs'));
  assert.ok(assets.has('/ddli.cn/app-icons.mjs'));
  const expected=[...assets.keys()].filter(isItab2331PublicAsset).map(p=>'public'+p).sort();
  assert.deepEqual(result.files.map(f=>f.path).sort(),expected);
  for(const item of result.files)assert.deepEqual(await readFile(path.join(result.output,item.path)),Buffer.from(assets.get(item.path.slice(6))));
  async function walk(dir,prefix=''){let files=[];for(const e of await readdir(dir,{withFileTypes:true})){assert.equal(e.isSymbolicLink(),false);const p=prefix+e.name;if(e.isDirectory())files.push(...await walk(path.join(dir,e.name),p+'/'));else files.push(p);}return files;}
  assert.deepEqual((await walk(result.output)).sort(),['native-delivery.json',...expected].sort());
  assert.equal(result.originalFiles,593);
  assert.equal(result.entry,'public/newtab.html');
  assert.equal(result.deploymentReady,false);
  assert.ok(expected.includes('public/ddli.cn/session-client.mjs'));
  assert.ok(!expected.includes('public/manifest.json'));
  assert.ok(!expected.includes('public/background.js'));
  await assert.rejects(prepareItab2331(name,{outputParent}),{code:'EEXIST'});
  for(const bad of ['../outside','native-2331-../outside','native-2331-X',''])await assert.rejects(prepareItab2331(bad,{outputParent}),/INVALID_EXPORT_NAME/);
});
