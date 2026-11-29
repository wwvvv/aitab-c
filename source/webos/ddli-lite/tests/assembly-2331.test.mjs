import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,writeFile,stat} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {prepareItab2331} from '../../../../tools/prepare-itab-2331.mjs';
import {buildAdminAssets} from '../src/admin-assets.mjs';
import {assembleMakers} from '../scripts/assemble-makers.mjs';
import {tempDirectory} from './temp-directory.mjs';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
test('Makers assembles real 2.3.31 exports locally without legacy boot files and rejects forged inputs',async t=>{
 const root=fileURLToPath(new URL('../../../../',import.meta.url));
 const work=await tempDirectory(t,'native-2331-makers-');
 const stage=await prepareItab2331('native-2331-makers-'+randomUUID(),{outputParent:work});
 const defaultsFile=path.join(work,'fixture-defaults.json');
 await writeFile(defaultsFile,JSON.stringify({navConfig:[],baseConfig:{},unionConfig:[]}));
 const output=path.join(work,'candidate'),options={nativeStage:stage.output,defaultsFile,origin:'http://127.0.0.1:18148',output,localCheck:true};
 const result=await assembleMakers(options);assert.equal(result.readyToDeploy,false);assert.equal(result.staticFiles,stage.files.length);
 const manifest=JSON.parse(await readFile(path.join(output,'assembly-manifest.json'),'utf8'));
 assert.equal(manifest.schemaVersion,2);assert.equal(manifest.nativeVersion,'2.3.31');assert.equal(manifest.localCheck,true);
 assert.deepEqual(manifest.rootAlias,{from:'/newtab.html',to:'/index.html'});
 const names=new Set(manifest.files.map(f=>f.path));
 assert.ok(!names.has('cloud-functions/native-boot.js'));assert.ok(!names.has('webos/ddli-lite/generated/native.mjs'));
 try{
  const admin=await buildAdminAssets(path.join(root,'artifacts/admin-public'));
  assert.equal(manifest.adminFiles,admin.size);assert.ok(manifest.adminFiles>0);assert.match(manifest.adminAssetsSHA256,/^[a-f0-9]{64}$/);
  for(const [route,{bytes}]of admin)assert.deepEqual(await readFile(path.join(output,'public'+route)),bytes);
  assert.ok(names.has('public/admin/index.html'));assert.ok(![...names].some(name=>name.startsWith('public/admin/')&&(name.endsWith('.map')||name.split('/').some(part=>part.startsWith('.')))));
 }catch(error){
  if(error.code!=='ENOENT')throw error
  assert.equal(manifest.adminFiles,0);assert.equal(manifest.adminAssetsSHA256,null)
  assert.ok(names.has('public/admin/index.html'))
 }
 assert.ok(names.has('public/ddli.cn/desktop-reset.mjs'));assert.ok(!names.has('cloud-functions/dtab/[[default]].js'));
 assert.deepEqual(await readFile(path.join(output,'public/index.html')),await readFile(path.join(stage.output,'public/newtab.html')));
 for(const item of manifest.files){const bytes=await readFile(path.join(output,item.path));assert.equal(bytes.length,item.bytes);assert.equal(sha(bytes),item.sha256);}
 const edgeone=JSON.parse(await readFile(path.join(output,'edgeone.json'),'utf8'));
 assert.deepEqual(edgeone.rewrites,[]);
 assert.deepEqual(edgeone.redirects,[]);
 assert.ok(edgeone.headers.some(rule=>rule.source==='/ddli.cn/desktop-reset.mjs'&&rule.headers.some(header=>header.key==='Content-Type')));
 const entry=await import(pathToFileURL(path.join(output,'webos/ddli-lite/generated/entry.mjs')).href);
 assert.equal((await entry.onRequest({})).status,503);
 const build=spawnSync(process.execPath,['assert-candidate.mjs'],{cwd:output,encoding:'utf8'});
 assert.notEqual(build.status,0);assert.match(build.stderr,/LOCAL_ARTIFACT_NOT_DEPLOYABLE/);
 await assert.rejects(assembleMakers(options),error=>error.code==='EEXIST');
 // A changed file with a matching forged manifest still fails independent source qualification.
 const file=path.join(stage.output,'public/ddli.cn/session-client.mjs');const changed=Buffer.from('export const forged=true;');await writeFile(file,changed);
 const manifestFile=path.join(stage.output,'native-delivery.json'),forged=JSON.parse(await readFile(manifestFile,'utf8'));
 Object.assign(forged.files.find(f=>f.path==='public/ddli.cn/session-client.mjs'),{bytes:changed.length,sha256:sha(changed)});
 await writeFile(manifestFile,JSON.stringify(forged));
 const bad=path.join(work,'rejected');await assert.rejects(assembleMakers({...options,output:bad}),/DELIVERY_REJECTED/);
 await assert.rejects(stat(bad),error=>error.code==='ENOENT');
});
