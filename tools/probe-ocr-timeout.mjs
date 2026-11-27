// Run only inside the disposable, network-disabled PDF engine probe container.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {performance} from 'node:perf_hooks';
import {convertPdf,limits} from '/app/webos/ddli-lite/tools/pdf-engine/engine.mjs';
const require=createRequire('/app/webos/ddli-lite/tools/pdf-engine/package.json');
const {createCanvas,loadImage}=require('@napi-rs/canvas');
assert.equal(limits.timeoutMs,60000);
const fixture=await loadImage('/app/ocr-probe.png');
const sample=createCanvas(fixture.width,fixture.height);
sample.getContext('2d').drawImage(fixture,0,0);
const sampleBytes=sample.toBuffer('image/png');
const baseline=await convertPdf({operation:'image-ocr',files:[{name:'baseline.png',bytes:sampleBytes}]});
assert.match(Buffer.from(baseline.bytes).toString('utf8'),/DDLI\s+OCR\s+2331/);
assert.ok(Buffer.from(baseline.bytes).toString('utf8').replace(/\s/g,'').includes('历史恢复测试'));
console.log(JSON.stringify({baselineRecognized:true,fixtureWidth:fixture.width,fixtureHeight:fixture.height}));
const canvas=createCanvas(4000,4000),ctx=canvas.getContext('2d');
ctx.fillStyle='white';ctx.fillRect(0,0,4000,4000);
// Reuse rendered, verified glyphs; do not depend on container-installed fonts.
for(let y=0;y<4000;y+=fixture.height)for(let x=0;x<4000;x+=fixture.width)ctx.drawImage(fixture,x,y);
const bytes=canvas.toBuffer('image/png');
assert.ok(bytes.length<=limits.maxBytes);
const started=performance.now();let code='SUCCESS';
try{await convertPdf({operation:'image-ocr',files:[{name:'synthetic-dense.png',bytes}]});}
catch(error){code=error.code||error.name;}
const elapsedMs=Math.round(performance.now()-started);
const report={checkedAt:new Date().toISOString(),syntheticOnly:true,baselineRecognized:true,width:4000,height:4000,inputBytes:bytes.length,realTimers:true,engineCode:code,elapsedMs,timeoutObserved:code==='TIMEOUT',browserVerified:false};
console.log(JSON.stringify(report));
assert.equal(code,'TIMEOUT','Fixture must actually reach the real engine timeout; a different failure is not a pass');
assert.ok(elapsedMs>=59000&&elapsedMs<75000,'Worker termination must settle promptly after the real timeout');
// No process.exit: normal container exit is additional evidence no worker keeps it alive.
