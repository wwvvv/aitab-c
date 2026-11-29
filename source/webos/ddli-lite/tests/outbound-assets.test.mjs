import test from 'node:test';
import assert from 'node:assert/strict';
import {removeInstallVersionCheck,rewriteLocalMediaParameters} from '../src/itab-2331-outbound.mjs';
import {checkPublicWidgetOutput} from '../../../../tools/check-public-widget-output.mjs';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';

test('extension install does not poll the retired upstream version endpoint',()=>{
 const input='chrome.runtime.sendMessage({type:"getInstallReason"},t=>{if(t===chrome.runtime.OnInstalledReason.INSTALL)return fetch("https://base.itab.link/itab/version").then(e=>e.json()).then(t=>{B.value=!0});localStorage.removeItem("use-chrome-search"),B.value=!1,e(!1)})})}function q(e)';
 const output=removeInstallVersionCheck('stocksCache-Bg9B71aN.js',input);
 assert.doesNotMatch(output,/itab\.link|itab\/version/);
 assert.match(output,/localStorage\.removeItem\("use-chrome-search"\)/);
 assert.equal(removeInstallVersionCheck('other.js',input),input);
 assert.throws(()=>removeInstallVersionCheck('stocksCache-Bg9B71aN.js','fetch("https://base.itab.link/itab/version")'),/ITAB_VERSION_CHECK_SEAM_CHANGED/);
});

test('local media transformations use app parameters instead of upstream query keys',()=>{
 const media='fetch(n+"?x-oss-process=image/average-hue")';
 assert.equal(rewriteLocalMediaParameters('getMainColor.js',media),'fetch(n+"?variant=image/average-hue")');
 const stock='e.get("/stock/quotes",{params:{secids:t}})';
 assert.equal(rewriteLocalMediaParameters('stock-BL-gP8Ua7.js',stock),'e.get("/stock/quotes",{params:{symbols:t}})');
 assert.equal(rewriteLocalMediaParameters('else.js',stock),stock);
 assert.equal(rewriteLocalMediaParameters('SearchEnginePicker.js','referrerpolicy:"no-referrer"'),'referrerpolicy:"same-origin"');
});

test('a nested published file containing the provider host fails the final output scan',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'aitab-output-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const dir=path.join(root,'public','__worker');await mkdir(dir,{recursive:true});
 const file=path.join(dir,'catalog.bin');await writeFile(file,'/aitab-assets/live/icons/a.svg');
 assert.equal(await checkPublicWidgetOutput(root),1);
 await writeFile(file,'https://files.itab.link/icons/a.svg');
 await assert.rejects(checkPublicWidgetOutput(root),/PUBLIC_PROVIDER_HOST_IN_OUTPUT/);
});
