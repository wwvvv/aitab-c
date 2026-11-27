// Synthetic OCR feasibility check only. No site uploads or database access.
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const require=createRequire(new URL('../source/webos/ddli-lite/tools/pdf-engine/package.json',import.meta.url));
const {createCanvas}=require('@napi-rs/canvas');
const {createWorker}=require('tesseract.js');
const canvas=createCanvas(1000,220),ctx=canvas.getContext('2d');
ctx.fillStyle='white';ctx.fillRect(0,0,1000,220);ctx.fillStyle='black';
ctx.font='48px "Microsoft YaHei", sans-serif';
ctx.fillText('DDLI OCR 2331',40,85);ctx.fillText('历史恢复测试',40,165);
const root=new URL('../',import.meta.url),file=new URL('artifacts/itab-2.3.31/ocr-probe.png',root);
await writeFile(file,canvas.toBuffer('image/png'));
const models=[];
for(const code of ['eng','chi_sim']){
 const path=join(dirname(require.resolve('@tesseract.js-data/'+code)),'4.0.0_best_int',code+'.traineddata.gz');
 const data=await readFile(path);models.push({code,data});
}
const modelDir=new URL('artifacts/ocr-probe-models/',root);await mkdir(modelDir,{recursive:true});
for(const m of models)await writeFile(new URL(m.code+'.traineddata.gz',modelDir),m.data);
let worker;const started=Date.now();
const watchdog=setTimeout(()=>{console.error('OCR probe timed out');process.exit(1);},60000);
try{
 worker=await createWorker(['eng','chi_sim'],1,{langPath:fileURLToPath(modelDir),cacheMethod:'none',logger:()=>{},errorHandler:()=>{}});
 const {data}=await worker.recognize(await readFile(file));
 const text=data.text;assert.match(text,/DDLI\s+OCR\s+2331/);assert.ok(text.replace(/\s/g,'').includes('历史恢复测试'));
 const report={timestamp:new Date().toISOString(),passed:true,syntheticOnly:true,siteIntegrated:false,
  engineVersion:require('tesseract.js/package.json').version,elapsedMs:Date.now()-started,
  text,models:models.map(m=>({code:m.code,bytes:m.data.length,sha256:createHash('sha256').update(m.data).digest('hex')})),
  modelSource:'installed pinned npm data packages, staged local model directory',cacheMethod:'none',networkIsolationTested:false};
 await writeFile(new URL('artifacts/itab-2.3.31/ocr-probe.json',root),JSON.stringify(report,null,2));console.log(report);
}finally{await worker?.terminate();clearTimeout(watchdog);}
