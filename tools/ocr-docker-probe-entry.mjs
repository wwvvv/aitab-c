// Run only in the disposable no-network OCR probe container.
import {createRequire} from 'node:module';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const require=createRequire('/app/webos/ddli-lite/tools/pdf-engine/package.json');
const {createWorker}=require('tesseract.js');
const hashes={eng:'45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91',chi_sim:'b8a23f10c7de500891eb458a8adc9cc58ab7f242f08b7d149f5e9aea4ad5db7c'};
await mkdir('/tmp/models');
for(const code of Object.keys(hashes)){
 const bytes=await readFile(join(dirname(require.resolve('@tesseract.js-data/'+code)),'4.0.0_best_int',code+'.traineddata.gz'));
 assert.equal(createHash('sha256').update(bytes).digest('hex'),hashes[code]);
 await writeFile('/tmp/models/'+code+'.traineddata.gz',bytes);
}
let worker;const started=Date.now();
const timeout=setTimeout(()=>{console.error('OCR probe exceeded 60 seconds');process.exit(1);},60000);
try{
 worker=await createWorker(['eng','chi_sim'],1,{langPath:'/tmp/models',cacheMethod:'none',logger:()=>{},errorHandler:()=>{}});
 const {data}=await worker.recognize(await readFile('/probe.png'));
 assert.match(data.text,/DDLI\s+OCR\s+2331/);assert.ok(data.text.replace(/\s/g,'').includes('历史恢复测试'));
 console.log(JSON.stringify({passed:true,syntheticOnly:true,engineVersion:require('tesseract.js/package.json').version,
  elapsedMs:Date.now()-started,text:data.text,modelHashes:hashes,uid:process.getuid(),siteIntegrated:false}));
}finally{await worker?.terminate();clearTimeout(timeout);}
