import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createCanvas,loadImage} from '@napi-rs/canvas';
import {readFile} from 'node:fs/promises';
import {convertPdf,availableOperations} from '../engine.mjs';
import {prepareOcrModels} from '../ocr-models.mjs';
const directory=process.env.DDLI_OCR_MODELS_DIR||fileURLToPath(new URL('../../../../../../artifacts/ocr-engine-test-models/',import.meta.url));
if(!process.env.DDLI_OCR_MODELS_DIR)await prepareOcrModels(directory);
process.env.DDLI_OCR_MODELS_DIR=directory;
const fixture=process.env.DDLI_OCR_TEST_PNG?await loadImage(await readFile(process.env.DDLI_OCR_TEST_PNG)):null;
const canvas=createCanvas(fixture?.width||700,fixture?.height||120),ctx=canvas.getContext('2d');
ctx.fillStyle='white';ctx.fillRect(0,0,700,120);ctx.fillStyle='black';ctx.font='48px "Microsoft YaHei", sans-serif';ctx.fillText('DDLI OCR 2331',25,80);
if(fixture)ctx.drawImage(fixture,0,0);
const png=canvas.toBuffer('image/png'),jpg=canvas.toBuffer('image/jpeg');
function bmp(){
 const w=canvas.width,h=canvas.height,stride=Math.ceil(w*3/4)*4,bytes=Buffer.alloc(54+stride*h),pixels=ctx.getImageData(0,0,w,h).data;
 bytes.write('BM');bytes.writeUInt32LE(bytes.length,2);bytes.writeUInt32LE(54,10);bytes.writeUInt32LE(40,14);bytes.writeInt32LE(w,18);bytes.writeInt32LE(h,22);bytes.writeUInt16LE(1,26);bytes.writeUInt16LE(24,28);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const a=(y*w+x)*4,b=54+(h-1-y)*stride+x*3;bytes[b]=pixels[a+2];bytes[b+1]=pixels[a+1];bytes[b+2]=pixels[a];}
 return bytes;
}
const convert=(bytes,extra={})=>convertPdf({operation:'image-ocr',files:[{name:'sample.bin',bytes:new Uint8Array(bytes)}],...extra});
test('OCR recognizes actual PNG, JPEG and BMP bytes as UTF-8 text',async()=>{
 for(const bytes of [png,jpg,bmp()]){
  const value=await convert(bytes);assert.match(Buffer.from(value.bytes).toString('utf8'),/DDLI\s+OCR\s+2331/);
  if(fixture)assert.ok(Buffer.from(value.bytes).toString('utf8').replace(/\s/g,'').includes('历史恢复测试'));
  assert.equal(value.filename,'recognized.txt');assert.equal(value.contentType,'text/plain; charset=utf-8');
 }
});
test('OCR rejects non-image bytes, oversized image header and unsupported options',async()=>{
 await assert.rejects(convert(Buffer.from('%PDF-1.7')),e=>e.code==='INVALID_IMAGE');
 const large=bmp();large.writeInt32LE(100000,18);large.writeInt32LE(100000,22);
 await assert.rejects(convert(large),e=>e.code==='LIMIT_EXCEEDED');
 await assert.rejects(convert(png,{options:{pageRange:'all'}}),e=>e.code==='INVALID_INPUT');
 await assert.rejects(convert(png,{files:[{name:'a.png',bytes:png},{name:'b.png',bytes:png}]}),e=>e.code==='INVALID_INPUT');
});
test('OCR refuses missing local models without a network fallback',async()=>{
 process.env.DDLI_OCR_MODELS_DIR=directory+'/missing';
 try{await assert.rejects(convert(png),e=>e.code==='OCR_MODELS_UNAVAILABLE');}
 finally{process.env.DDLI_OCR_MODELS_DIR=directory;}
});
test('OCR blank images fail explicitly and active cancellation rejects',async()=>{
 const blank=createCanvas(300,100),c=blank.getContext('2d');c.fillStyle='white';c.fillRect(0,0,300,100);
 await assert.rejects(convert(blank.toBuffer('image/png')),e=>e.code==='NO_RECOGNIZED_TEXT');
 const controller=new AbortController(),pending=convert(png,{signal:controller.signal});
 const timer=setTimeout(()=>controller.abort(),100);
 try{await assert.rejects(pending,e=>e.code==='ABORTED');}finally{clearTimeout(timer);}
});


test('capability discovery omits OCR until pinned local models are ready',async()=>{
 assert.ok((await availableOperations()).includes('image-ocr'));
 process.env.DDLI_OCR_MODELS_DIR=directory+'/missing';
 try{const operations=await availableOperations();assert.ok(!operations.includes('image-ocr'));assert.ok(operations.includes('pdf-to-word'));}
 finally{process.env.DDLI_OCR_MODELS_DIR=directory;}
});
