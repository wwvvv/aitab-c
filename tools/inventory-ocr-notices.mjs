import assert from 'node:assert/strict';
import {readFile,readdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const root=new URL('../',import.meta.url);
const names=['tesseract.js','tesseract.js-core','@tesseract.js-data/eng','@tesseract.js-data/chi_sim'];
async function inventory(base){
 const result=[];
 for(const name of names){
  const dir=new URL(name+'/',base),pkg=JSON.parse(await readFile(new URL('package.json',dir),'utf8'));
  const notices=[];
  for(const file of (await readdir(dir)).filter(n=>/^(license|notice|copying)(\.|$)/i.test(n)).sort()){
   const bytes=await readFile(new URL(file,dir));
   notices.push({file,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});
  }
  result.push({name,version:pkg.version,declaredLicense:pkg.license,notices});
 }
 return result;
}
const container='ddlitab-history2331-web';
const inspected=JSON.parse(execFileSync('docker',['inspect',container],{encoding:'utf8'}))[0];
assert.equal(inspected.Config.Labels['com.docker.compose.project'],'ddlitabhistory2331');
assert.equal(inspected.State.Running,true);
const host=await inventory(new URL('source/webos/ddli-lite/tools/pdf-engine/node_modules/',root));
const code=`import {readFile,readdir} from 'node:fs/promises';import {createHash} from 'node:crypto';const names=${JSON.stringify(names)};${inventory.toString()};console.log(JSON.stringify(await inventory(new URL('file:///app/webos/ddli-lite/tools/pdf-engine/node_modules/'))));`;
const live=JSON.parse(execFileSync('docker',['exec',container,'node','--input-type=module','-e',code],{encoding:'utf8'}));
assert.deepEqual(live,host);
const report={checkedAt:new Date().toISOString(),scope:'Four OCR packages; top-level notice files only, not a legal clearance or whole dependency audit',container,image:inspected.Image,hostMatchesLive:true,packages:live,missingPackagedNoticeFiles:live.filter(p=>p.notices.length===0).map(p=>p.name),releaseNoticeReviewComplete:false};
await writeFile(new URL('artifacts/itab-2.3.31/ocr-notice-inventory.json',root),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report,null,2));
