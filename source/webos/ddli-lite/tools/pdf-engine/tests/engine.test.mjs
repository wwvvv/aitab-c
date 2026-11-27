import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { createCanvas, loadImage, DOMMatrix, ImageData, Path2D } from '@napi-rs/canvas';
import JSZip from 'jszip';
import ExcelJS from 'exceljs';
import { convertPdf, operations, limits } from '../engine.mjs';
Object.assign(globalThis, { DOMMatrix, ImageData, Path2D });
const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
const file = (bytes, name = 'sample.pdf') => ({ name, bytes: new Uint8Array(bytes) });
async function fixture(count = 1) {
  const pdf = await PDFDocument.create(); const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < count; i++) {
    const page = pdf.addPage([300, 200]);
    page.drawText(`Page ${i + 1} first line`, { x: 20, y: 150, size: 18, font });
    page.drawText('Second actual text', { x: 20, y: 100, size: 14, font });
    page.drawRectangle({ x: 20, y: 20, width: 50, height: 40, color: rgb(1, 0, 0) });
  }
  return pdf.save();
}
async function textOf(bytes) {
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0, isEvalSupported: false });
  try { const pdf = await task.promise; const pages = [];
    for (let n = 1; n <= pdf.numPages; n++) pages.push((await (await pdf.getPage(n)).getTextContent()).items.map(i => i.str).join(' '));
    return pages;
  } finally { await task.destroy(); }
}
async function convert(operation, bytes) { return convertPdf({ operation, files: [file(bytes)] }); }
async function inspectPng(bytes) {
  const im = await loadImage(bytes); assert.ok(im.width > 100 && im.height > 100);
  const c = createCanvas(im.width, im.height); const ctx = c.getContext('2d'); ctx.drawImage(im, 0, 0);
  const pixels = ctx.getImageData(0, 0, im.width, im.height).data;
  let red = 0, dark = 0;
  for (let i = 0; i < pixels.length; i += 4) { if (pixels[i] > 200 && pixels[i + 1] < 50) red++; if (pixels[i] < 80 && pixels[i + 1] < 80 && pixels[i + 2] < 80) dark++; }
  assert.ok(red > 100, 'real red rectangle rendered'); assert.ok(dark > 100, 'actual black text rendered');
}
test('manifest has exactly nine immutable implemented operations including OCR', () => { assert.deepEqual(operations, ['images-to-pdf','pdf-to-images','merge-pdf','split-pdf','image-ocr','compress-pdf','pdf-to-word','pdf-to-excel','pdf-to-ppt']); assert.ok(Object.isFrozen(operations)); });

test('BMP input preserves top/bottom colors and handles padded rows in either orientation',async()=>{
 function bmp(topDown=false){
  const width=3,height=2,stride=12,b=Buffer.alloc(54+stride*height);
  b.write('BM');b.writeUInt32LE(b.length,2);b.writeUInt32LE(54,10);b.writeUInt32LE(40,14);
  b.writeInt32LE(width,18);b.writeInt32LE(topDown?-height:height,22);b.writeUInt16LE(1,26);b.writeUInt16LE(24,28);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
   const offset=54+(topDown?y:height-1-y)*stride+x*3;b[offset+(y===0?2:0)]=255;
  }
  return b;
 }
 for(const topDown of [false,true]){
  const out=await convertPdf({operation:'images-to-pdf',files:[file(bmp(topDown),'image.bmp')]});
  const pdf=await PDFDocument.load(out.bytes);assert.equal(pdf.getPageCount(),1);
  assert.deepEqual([pdf.getPage(0).getWidth(),pdf.getPage(0).getHeight()],[3,2]);
  const zip=await JSZip.loadAsync((await convert('pdf-to-images',out.bytes)).bytes);
  const image=await loadImage(await zip.file('page-001.png').async('nodebuffer'));
  const canvas=createCanvas(image.width,image.height),ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
  const top=ctx.getImageData(0,0,1,1).data,bottom=ctx.getImageData(0,image.height-1,1,1).data;
  assert.ok(top[0]>200&&top[2]<50,'top row must stay red');
  assert.ok(bottom[2]>200&&bottom[0]<50,'bottom row must stay blue');
 }
 const oversized=bmp();oversized.writeInt32LE(100000,18);oversized.writeInt32LE(100000,22);
 await assert.rejects(convert('images-to-pdf',oversized),e=>e.code==='LIMIT_EXCEEDED');
 await assert.rejects(convert('images-to-pdf',bmp().subarray(0,54)),e=>e.code==='INVALID_IMAGE');
});
test('PNG and JPEG input order produces real PDF images', async () => {
  const c = createCanvas(40, 30); c.getContext('2d').fillStyle = 'red'; c.getContext('2d').fillRect(0, 0, 40, 30);
  const d = createCanvas(60, 50); d.getContext('2d').fillStyle = 'blue'; d.getContext('2d').fillRect(0, 0, 60, 50);
  const out = await convertPdf({ operation: 'images-to-pdf', files: [file(c.toBuffer('image/png'), 'a.png'), file(d.toBuffer('image/jpeg'), 'b.jpg')] });
  const pdf = await PDFDocument.load(out.bytes); assert.equal(pdf.getPageCount(), 2);
  assert.deepEqual(pdf.getPages().map(p => [p.getWidth(), p.getHeight()]), [[40, 30], [60, 50]]);
  const z = await JSZip.loadAsync((await convert('pdf-to-images', out.bytes)).bytes);
  for (const [i, channel] of [[1, 0], [2, 2]]) {
    const image = await loadImage(await z.file(`page-00${i}.png`).async('nodebuffer'));
    const cv = createCanvas(image.width, image.height); const ctx = cv.getContext('2d'); ctx.drawImage(image, 0, 0);
    assert.ok(ctx.getImageData(10, 10, 1, 1).data[channel] > 200);
  }
});
test('merge preserves all page text in input order and caller buffers', async () => {
  const a = await fixture(1), b = await fixture(2), before = Buffer.from(a);
  const out = await convertPdf({ operation: 'merge-pdf', files: [file(a), file(b)] });
  assert.deepEqual(Buffer.from(a), before); assert.equal(out.contentType, 'application/pdf');
  const pages = await textOf(out.bytes); assert.equal(pages.length, 3);
  assert.match(pages[0], /Page 1 first line/); assert.match(pages[2], /Page 2 first line/);
});
test('split ZIP contains individually parseable pages in order', async () => {
  const out = await convert('split-pdf', await fixture(2)); const zip = await JSZip.loadAsync(out.bytes);
  assert.deepEqual(Object.keys(zip.files), ['page-001.pdf', 'page-002.pdf']);
  for (let n = 1; n <= 2; n++) assert.match((await textOf(await zip.file(`page-00${n}.pdf`).async('uint8array')))[0], new RegExp(`Page ${n} first line`));
});
test('compress reopens with identical text without promising smaller size', async () => {
  const src = await fixture(2); const out = await convert('compress-pdf', src);
  assert.deepEqual(await textOf(out.bytes), await textOf(src));
});
test('render PNG ZIP contains real text and rectangle pixels', async () => {
  const zip = await JSZip.loadAsync((await convert('pdf-to-images', await fixture(2))).bytes);
  assert.equal(Object.keys(zip.files).length, 2);
  for (const entry of Object.values(zip.files)) await inspectPng(await entry.async('nodebuffer'));
});
test('Word XML retains actual text and content order', async () => {
  const out = await convert('pdf-to-word', await fixture(2)); const zip = await JSZip.loadAsync(out.bytes);
  const xml = await zip.file('word/document.xml').async('string');
  assert.ok(xml.indexOf('Page 1 first line') < xml.indexOf('Second actual text'));
  assert.ok(xml.indexOf('Second actual text') < xml.indexOf('Page 2 first line'));
  assert.match(xml, /Page 2 first line/); assert.ok(zip.file('[Content_Types].xml'));
});
test('Excel workbook has page sheets and real ordered text cells', async () => {
  const out = await convert('pdf-to-excel', await fixture(2)); const book = new ExcelJS.Workbook(); await book.xlsx.load(out.bytes);
  assert.deepEqual(book.worksheets.map(s => s.name), ['Page 1', 'Page 2']);
  assert.match(book.worksheets[0].getCell('B2').value, /Page 1 first line/);
  assert.match(book.worksheets[0].getCell('B3').value, /Second actual text/);
  assert.match(book.worksheets[1].getCell('B2').value, /Page 2 first line/);
});
test('PPTX contains two slides and real rendered page PNG media', async () => {
  const out = await convert('pdf-to-ppt', await fixture(2)); const zip = await JSZip.loadAsync(out.bytes);
  assert.equal(Object.keys(zip.files).filter(k => /^ppt\/slides\/slide\d+\.xml$/.test(k)).length, 2);
  const media = Object.values(zip.files).filter(f => /^ppt\/media\/.*\.png$/.test(f.name)); assert.equal(media.length, 2);
  for (const entry of media) await inspectPng(await entry.async('nodebuffer'));
});
test('explicit unsupported, invalid input, byte and file limits', async () => {
  for (const operation of ['word-to-pdf','ppt-to-pdf','excel-to-pdf','ocr']) await assert.rejects(convertPdf({ operation, files: [] }), { code: 'UNSUPPORTED_OPERATION' });
  for (const files of [[], ['https://example.com/x.pdf'], [file(new Uint8Array([1]), '../x.pdf')], [{name:'a.pdf',bytes:'D:/a.pdf'}]])
    await assert.rejects(convertPdf({operation:'merge-pdf',files}), {code:'INVALID_INPUT'});
  await assert.rejects(convertPdf({operation:'merge-pdf',files:Array(21).fill(file(new Uint8Array([1])))}), {code:'LIMIT_EXCEEDED'});
  await assert.rejects(convert('merge-pdf',new Uint8Array(limits.maxBytes + 1)), {code:'LIMIT_EXCEEDED'});
  await assert.rejects(convert('merge-pdf',new Uint8Array([1,2,3])), {code:'INVALID_PDF'});
  await assert.rejects(convert('images-to-pdf',new Uint8Array([1,2,3])), {code:'INVALID_IMAGE'});
});
test('page cap applies to single PDF and merged total', async () => {
  await assert.rejects(convert('compress-pdf',await fixture(51)), {code:'LIMIT_EXCEEDED'});
  const bytes = await fixture(26);
  await assert.rejects(convertPdf({operation:'merge-pdf',files:[file(bytes),file(bytes)]}), {code:'LIMIT_EXCEEDED'});
});
test('blank scanned-style PDF does not pretend OCR succeeded', async () => {
  const doc = await PDFDocument.create(); doc.addPage([100, 100]); const bytes = await doc.save();
  for (const operation of ['pdf-to-word','pdf-to-excel'])
    await assert.rejects(convert(operation,bytes), {code:'NO_EXTRACTABLE_TEXT'});
});
test('format/cardinality checks and oversized PNG header are rejected', async () => {
  const bytes = await fixture();
  await assert.rejects(convertPdf({operation:'split-pdf',files:[file(bytes),file(bytes)]}),{code:'INVALID_INPUT'});
  await assert.rejects(convert('compress-pdf',Buffer.from('%PDF-1.7\nnot a document')),{code:'INVALID_PDF'});
  const c = createCanvas(2,2); const png = c.toBuffer('image/png'); png.writeUInt32BE(100000,16); png.writeUInt32BE(100000,20);
  await assert.rejects(convert('images-to-pdf',png),{code:'LIMIT_EXCEEDED'});
});
test('encryption trailer is rejected rather than bypassed', async () => {
  const doc = await PDFDocument.create(); doc.addPage([100,100]);
  doc.context.trailerInfo.Encrypt = doc.context.register(doc.context.obj({Filter:'Standard'}));
  await assert.rejects(convert('compress-pdf',await doc.save()),{code:'ENCRYPTED_PDF'});
});
test('pre-abort and in-flight abort terminate cleanly', async () => {
  const bytes = await fixture(); const pre = new AbortController(); pre.abort();
  await assert.rejects(convertPdf({operation:'merge-pdf',files:[file(bytes)],signal:pre.signal}), {code:'ABORTED'});
  const active = new AbortController(); const pending = convertPdf({operation:'pdf-to-images',files:[file(bytes)],signal:active.signal});
  setTimeout(() => active.abort(), 30); await assert.rejects(pending, {code:'ABORTED'});
});
test('timeout terminates worker (mock timer, real worker)', async t => {
  const bytes = await fixture(); t.mock.timers.enable({apis:['setTimeout']});
  const pending = convertPdf({operation:'pdf-to-images',files:[file(bytes)]});
  const assertion = assert.rejects(pending,{code:'TIMEOUT'});
  t.mock.timers.tick(limits.timeoutMs + 1); await assertion; t.mock.timers.reset();
});

test('options pageRange reaches worker and selects actual Word text', async () => {
  const out = await convertPdf({operation:'pdf-to-word', files:[file(await fixture(4))], options:{pageRange:'2-3'}});
  const xml = await (await JSZip.loadAsync(out.bytes)).file('word/document.xml').async('string');
  assert.match(xml, /Page 2 first line/); assert.match(xml, /Page 3 first line/);
  assert.doesNotMatch(xml, /Page [14] first line/);
});

test('merge ranges preserve file order and selected page text', async () => {
  const bytes = await fixture(4), before = Buffer.from(bytes);
  const ranges = Object.freeze(['3-4', '1-2']);
  const out = await convertPdf({operation:'merge-pdf',files:[file(bytes),file(bytes)],options:Object.freeze({ranges})});
  assert.deepEqual((await textOf(out.bytes)).map(s => /Page (\d+)/.exec(s)[1]), ['3','4','1','2']);
  assert.deepEqual(Buffer.from(bytes), before);
});

test('split groups retain multi-page contents, order and repeated pages', async () => {
  const out = await convertPdf({operation:'split-pdf',files:[file(await fixture(4))],options:{splitRanges:'1-2,3-4,2'}});
  const zip = await JSZip.loadAsync(out.bytes);
  assert.deepEqual(Object.keys(zip.files), ['group-001.pdf','group-002.pdf','group-003.pdf']);
  for (const [i, expected] of [[1,['1','2']], [2,['3','4']], [3,['2']]]) {
    const bytes = await zip.file(`group-00${i}.pdf`).async('uint8array');
    assert.equal((await PDFDocument.load(bytes)).getPageCount(), expected.length);
    assert.deepEqual((await textOf(bytes)).map(s => /Page (\d+)/.exec(s)[1]), expected);
  }
});

test('Excel page selection keeps original page numbers and actual cells', async () => {
  const out = await convertPdf({operation:'pdf-to-excel',files:[file(await fixture(4))],options:{pageRange:'2-3'}});
  const book = new ExcelJS.Workbook(); await book.xlsx.load(out.bytes);
  assert.deepEqual(book.worksheets.map(s => s.name), ['Page 2','Page 3']);
  assert.match(book.worksheets[0].getCell('B2').value, /Page 2 first line/);
  assert.match(book.worksheets[1].getCell('B2').value, /Page 3 first line/);
});

test('selected JPEG and PNG use real encoding, DPI dimensions and page-specific pixels', async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage([300,200]).drawRectangle({x:0,y:0,width:300,height:200,color:rgb(0,0,1)});
  pdf.addPage([300,200]).drawRectangle({x:0,y:0,width:300,height:200,color:rgb(1,0,0)});
  const bytes = await pdf.save();
  for (const [imageFormat,dpi] of [['jpg',200],['png',72],['jpg',300],['png',108]]) {
    const out = await convertPdf({operation:'pdf-to-images',files:[file(bytes)],options:{pageRange:'2',imageFormat,dpi}});
    const zip = await JSZip.loadAsync(out.bytes);
    assert.deepEqual(Object.keys(zip.files), [`page-002.${imageFormat}`]);
    const encoded = await zip.file(`page-002.${imageFormat}`).async('nodebuffer');
    assert.deepEqual([...encoded.subarray(0,imageFormat === 'jpg' ? 3 : 8)],
      imageFormat === 'jpg' ? [255,216,255] : [137,80,78,71,13,10,26,10]);
    const im = await loadImage(encoded);
    assert.deepEqual([im.width,im.height], [Math.floor(300*dpi/72),Math.floor(200*dpi/72)]);
    const cv = createCanvas(im.width,im.height), ctx=cv.getContext('2d'); ctx.drawImage(im,0,0);
    const pixel=ctx.getImageData(10,10,1,1).data;
    assert.ok(pixel[0]>240 && pixel[1]<10 && pixel[2]<10, 'selected second page is red, not first blue page');
  }
});

test('render defaults and all aliases remain PNG at 108 DPI', async () => {
  const bytes=await fixture(2);
  for (const options of [{}, {pageRange:'all'}, {pageRange:'0-0'}]) {
    const zip=await JSZip.loadAsync((await convertPdf({operation:'pdf-to-images',files:[file(bytes)],options})).bytes);
    assert.deepEqual(Object.keys(zip.files), ['page-001.png','page-002.png']);
    const im=await loadImage(await zip.file('page-001.png').async('nodebuffer'));
    assert.deepEqual([im.width,im.height],[450,300]);
  }
});

test('large-page rendering downsamples to both pixel and edge limits', async () => {
  for (const size of [[10000,10000],[10000,100]]) {
    const doc=await PDFDocument.create(); doc.addPage(size);
    const zip=await JSZip.loadAsync((await convertPdf({operation:'pdf-to-images',files:[file(await doc.save())],options:{dpi:300,imageFormat:'jpg'}})).bytes);
    const im=await loadImage(await zip.file('page-001.jpg').async('nodebuffer'));
    assert.ok(im.width*im.height<=limits.maxRenderPixels);
    assert.ok(Math.max(im.width,im.height)<=4096);
    assert.equal(im.width, size[1]===10000 ? 2000 : 4096);
  }
});

test('PPT selection has only selected slide, stays PNG and matches selected rendering', async () => {
  const bytes=await fixture(3), options={pageRange:'2'};
  const zip=await JSZip.loadAsync((await convertPdf({operation:'pdf-to-ppt',files:[file(bytes)],options})).bytes);
  assert.equal(Object.keys(zip.files).filter(k=>/^ppt\/slides\/slide\d+\.xml$/.test(k)).length,1);
  const media=Object.values(zip.files).filter(f=>/^ppt\/media\/.*\.png$/.test(f.name));
  assert.equal(media.length,1);
  const expected=await JSZip.loadAsync((await convertPdf({operation:'pdf-to-images',files:[file(bytes)],options})).bytes);
  assert.deepEqual(await media[0].async('nodebuffer'),await expected.file('page-002.png').async('nodebuffer'));
  await inspectPng(await media[0].async('nodebuffer'));
});

test('strict options reject unknown, exotic, oversized, invalid numeric and cross-operation values', async () => {
  const bytes=await fixture(4), files=[file(bytes)];
  const reject=(operation,options)=>assert.rejects(convertPdf({operation,files,options}),{code:'INVALID_INPUT'});
  for (const options of [null,[],true,1,'x',new Date(),new Map(),{password:'x'},{layout:'x'},{ocr:true},
    {pageRange:undefined},{pageRange:'1'.repeat(33)},{[Symbol('x')]:true},
    Object.defineProperty({},'pageRange',{get(){throw Error('must not execute');}})])
    await reject('pdf-to-images',options);
  for (const dpi of [NaN,Infinity,-Infinity,0,71.99,300.01,'200',null]) await reject('pdf-to-images',{dpi});
  for (const imageFormat of ['jpeg','PNG','gif',null,1]) await reject('pdf-to-images',{imageFormat});
  const allowed={pageRange:['pdf-to-word','pdf-to-excel','pdf-to-ppt','pdf-to-images'],splitRanges:['split-pdf'],ranges:['merge-pdf'],imageFormat:['pdf-to-images'],dpi:['pdf-to-images']};
  for (const operation of operations)
    for (const [key,value] of Object.entries({pageRange:'all',splitRanges:'1',ranges:['all'],imageFormat:'png',dpi:200}))
      if (!allowed[key].includes(operation)) await reject(operation,{[key]:value});
  for (const ranges of [[],['all','all'],[null],new Array(1),'all']) await reject('merge-pdf',{ranges});
  for (const splitRanges of ['', '1,',',1','1,,2','1;2','1'.repeat(1025),Array(51).fill('1').join(',')])
    await reject('split-pdf',{splitRanges});
});

test('ranges reject out-of-bounds, inverted, zero and NaN without clipping on every route', async () => {
  const files=[file(await fixture(4))];
  for (const range of ['0','0-1','1-0','3-2','5','1-5','NaN','1-NaN','-1','1.5','1e1','01','1,2',' all','1-2 ','2\n','1-2\r\n','9007199254740992']) {
    for (const operation of ['pdf-to-word','pdf-to-excel','pdf-to-ppt','pdf-to-images','merge-pdf','split-pdf']) {
      if (operation === 'split-pdf' && range === '1,2') continue; // Valid two-group syntax.
      const options=operation==='merge-pdf'?{ranges:[range]}:operation==='split-pdf'?{splitRanges:range}:{pageRange:range};
      await assert.rejects(convertPdf({operation,files,options}),{code:'INVALID_INPUT'}, `${operation}: ${range}`);
    }
  }
});

test('split cumulative copy limit counts overlapping and repeated groups; 50 succeeds', async () => {
  const files=[file(await fixture(26))];
  await assert.rejects(convertPdf({operation:'split-pdf',files,options:{splitRanges:'1-26,1-25'}}),{code:'LIMIT_EXCEEDED'});
  const zip=await JSZip.loadAsync((await convertPdf({operation:'split-pdf',files,options:{splitRanges:'1-25,1-25'}})).bytes);
  for (const entry of Object.values(zip.files))
    assert.equal((await PDFDocument.load(await entry.async('uint8array'))).getPageCount(),25);
});

test('merge cumulative selected limit counts repeated inputs; selected 50 succeeds, 51 fails', async () => {
  const bytes=await fixture(26), files=[file(bytes),file(bytes)];
  await assert.rejects(convertPdf({operation:'merge-pdf',files,options:{ranges:['all','1-25']}}),{code:'LIMIT_EXCEEDED'});
  const out=await convertPdf({operation:'merge-pdf',files,options:{ranges:['1-25','1-25']}});
  const pages=await textOf(out.bytes); assert.equal(pages.length,50);
  assert.match(pages[24],/Page 25 first line/); assert.match(pages[25],/Page 1 first line/);
});
