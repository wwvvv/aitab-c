import { parentPort, workerData } from 'node:worker_threads';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { PDFDocument, EncryptedPDFError } from 'pdf-lib';
import JSZip from 'jszip';
import { limits, PdfEngineError, pageIndices, validateOptions } from './engine.mjs';

const fail = (code, message) => { throw new PdfEngineError(code, message); };
const checkPages = n => { if (!n || n > limits.maxPages) fail('LIMIT_EXCEEDED', 'PDF must contain 1 to 50 total pages.'); };
const result = (bytes, filename, contentType) => {
  if (bytes.byteLength > limits.maxOutputBytes) fail('LIMIT_EXCEEDED', 'Output exceeds 64 MiB.');
  return { bytes: new Uint8Array(bytes), filename, contentType };
};
const pdfResult = bytes => result(bytes, 'converted.pdf', 'application/pdf');
async function zipResult(zip, name) { return result(await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }), name, 'application/zip'); }
async function load(bytes) {
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true });
    doc.getPageCount(); // Force lazy page-tree validation inside INVALID_PDF boundary.
    return doc;
  }
  catch (e) {
    // pdf-lib 1.17.1 ES5 Error subclasses do not retain instanceof identity.
    const encrypted = e instanceof EncryptedPDFError || e.message?.startsWith('Input document to `PDFDocument.load` is encrypted.');
    fail(encrypted ? 'ENCRYPTED_PDF' : 'INVALID_PDF', 'PDF is invalid or encrypted.');
  }
}

async function run({ operation, files, options = {} }) {
  options = validateOptions(operation, options, files.length);
  if(operation==='image-ocr'){const {recognizeImage}=await import('./ocr.mjs');return recognizeImage(files[0].bytes);}
  if (operation === 'images-to-pdf') {
    const pdf = await PDFDocument.create();
    for (const { bytes } of files) {
      const png = bytes.length >= 24 && Buffer.from(bytes.subarray(0, 8)).equals(Buffer.from([137,80,78,71,13,10,26,10]));
      const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
      const bmp = bytes[0] === 66 && bytes[1] === 77;
      if (!png && !jpeg && !bmp) fail('INVALID_IMAGE', 'Only PNG, JPEG and BMP bytes are supported.');
      // Header dimensions checked before decoding to limit decompression allocation.
      const { imageSize } = await import('image-size');
      let size;
      try { size = imageSize(bytes); } catch { fail('INVALID_IMAGE', 'Invalid image header.'); }
      if (!Number.isSafeInteger(size.width) || !Number.isSafeInteger(size.height) || size.width <= 0 || size.height <= 0 || size.width * size.height > limits.maxImagePixels)
        fail('LIMIT_EXCEEDED', 'Image exceeds 16 million pixels.');
      let image;
      try {
        if(bmp){
          // Decode only after header limits; encode PNG in worker memory, never to disk.
          const header=Buffer.from(bytes);
          if(header.length<26)throw Error('Truncated BMP');
          const declared=header.readUInt32LE(2),offset=header.readUInt32LE(10),dib=header.readUInt32LE(14);
          if(declared>header.length||dib<12||14+dib>header.length||offset<14+dib||offset>=header.length)throw Error('Invalid BMP bounds');
          if(dib>=40){
            const compression=header.readUInt32LE(30),bits=header.readUInt16LE(28);
            if([0,3,6].includes(compression)&&(![1,4,8,16,24,32].includes(bits)||offset+Math.ceil(size.width*bits/32)*4*size.height>header.length))throw Error('Truncated BMP pixels');
          }
          const {loadImage,createCanvas}=await import('@napi-rs/canvas');
          const decoded=await loadImage(Buffer.from(bytes));
          if(decoded.width!==size.width||decoded.height!==size.height)throw Error('Image dimensions changed');
          const canvas=createCanvas(size.width,size.height);
          canvas.getContext('2d').drawImage(decoded,0,0);
          image=await pdf.embedPng(canvas.toBuffer('image/png'));
        }else image = png ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
      }
      catch { fail('INVALID_IMAGE', 'Image could not be decoded.'); }
      const scale = Math.min(1, 14400 / Math.max(image.width, image.height));
      const width = image.width * scale, height = image.height * scale;
      pdf.addPage([width, height]).drawImage(image, { x: 0, y: 0, width, height });
    }
    return pdfResult(await pdf.save());
  }
  // Validate every source (up to 50 pages each); merge caps selected copied pages below.
  const docs = [];
  for (const { bytes } of files) {
    if (!Buffer.from(bytes.subarray(0, 1024)).includes(Buffer.from('%PDF-')))
      fail('INVALID_PDF', 'Missing PDF header.');
    const doc = await load(bytes); checkPages(doc.getPageCount()); docs.push(doc);
  }
  if (operation === 'merge-pdf') {
    const merged = await PDFDocument.create();
    const selections = docs.map((doc, i) => pageIndices(options.ranges?.[i] ?? 'all', doc.getPageCount()));
    checkPages(selections.reduce((n, pages) => n + pages.length, 0));
    for (let i = 0; i < docs.length; i++)
      for (const page of await merged.copyPages(docs[i], selections[i])) merged.addPage(page);
    return pdfResult(await merged.save());
  }
  if (operation === 'compress-pdf') return pdfResult(await docs[0].save({ useObjectStreams: true }));
  if (operation === 'split-pdf') {
    const zip = new JSZip();
    const groups = options.splitRanges === undefined
      ? docs[0].getPageIndices().map(i => [i])
      : options.splitRanges.split(',').map(range => pageIndices(range, docs[0].getPageCount()));
    checkPages(groups.reduce((n, pages) => n + pages.length, 0));
    for (let i = 0; i < groups.length; i++) {
      const pdf = await PDFDocument.create();
      for (const page of await pdf.copyPages(docs[0], groups[i])) pdf.addPage(page);
      const prefix = options.splitRanges === undefined ? 'page' : 'group';
      zip.file(`${prefix}-${String(i + 1).padStart(3, '0')}.pdf`, await pdf.save());
    }
    return zipResult(zip, 'pages.zip');
  }
  const canvas = await import('@napi-rs/canvas');
  globalThis.DOMMatrix ??= canvas.DOMMatrix;
  globalThis.ImageData ??= canvas.ImageData;
  globalThis.Path2D ??= canvas.Path2D;
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const require = createRequire(import.meta.url);
  const root = dirname(require.resolve('pdfjs-dist/package.json')).replaceAll('\\', '/') + '/';
  const task = getDocument({ data: new Uint8Array(files[0].bytes), isEvalSupported: false,
    useSystemFonts: false, standardFontDataUrl: root + 'standard_fonts' + '/',
    cMapUrl: root + 'cmaps' + '/', cMapPacked: true, wasmUrl: root + 'wasm' + '/',
    verbosity: 0, stopAtErrors: true });
  try {
    const pdf = await task.promise; checkPages(pdf.numPages);
    const texts = [], images = [];
    let outputBytes = 0;
    const selected = pageIndices(options.pageRange ?? 'all', pdf.numPages);
    for (const index of selected) {
      const n = index + 1;
      const page = await pdf.getPage(n);
      if (operation === 'pdf-to-word' || operation === 'pdf-to-excel') {
        const content = await page.getTextContent();
        // PDF content order, never guessed columns or synthetic OCR text.
        let line = ''; const lines = [];
        for (const item of content.items) {
          if (typeof item.str !== 'string') continue;
          line += item.str;
          if (item.hasEOL) { lines.push(line); line = ''; } else line += ' ';
        }
        if (line.trim()) lines.push(line.trimEnd());
        texts.push(lines);
      } else {
        const base = page.getViewport({ scale: 1 });
        const scale = Math.min((options.dpi ?? 108) / 72, Math.sqrt(limits.maxRenderPixels / (base.width * base.height)), 4096 / Math.max(base.width, base.height));
        const viewport = page.getViewport({ scale });
        if (!Number.isFinite(viewport.width) || viewport.width <= 0 || !Number.isFinite(viewport.height) || viewport.height <= 0)
          fail('INVALID_PDF', 'Invalid page dimensions.');
        const surface = canvas.createCanvas(Math.max(1, Math.floor(viewport.width)), Math.max(1, Math.floor(viewport.height)));
        await page.render({ canvasContext: surface.getContext('2d'), viewport, background: 'rgb(255,255,255)' }).promise;
        const bytes = surface.toBuffer(options.imageFormat === 'jpg' ? 'image/jpeg' : 'image/png'); outputBytes += bytes.length;
        if (outputBytes > limits.maxOutputBytes) fail('LIMIT_EXCEEDED', 'Rendered pages exceed 64 MiB.');
        images.push({ bytes, width: surface.width, height: surface.height });
        surface.width = surface.height = 1;
      }
      page.cleanup();
    }
    if (operation === 'pdf-to-images') {
      const zip = new JSZip(); images.forEach((im, i) => zip.file(`page-${String(selected[i] + 1).padStart(3, '0')}.${options.imageFormat ?? 'png'}`, im.bytes));
      return zipResult(zip, 'pages.zip');
    }
    if ((operation === 'pdf-to-word' || operation === 'pdf-to-excel') && !texts.some(lines => lines.some(line => line.trim())))
      fail('NO_EXTRACTABLE_TEXT', 'PDF contains no extractable text; OCR is not implemented.');
    if (operation === 'pdf-to-word') {
      const { Document, Paragraph, Packer } = await import('docx');
      const doc = new Document({ sections: texts.map(lines => ({ children: lines.length ? lines.map(text => new Paragraph(text)) : [new Paragraph('')] })) });
      return result(await Packer.toBuffer(doc), 'converted.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    }
    if (operation === 'pdf-to-excel') {
      const { default: ExcelJS } = await import('exceljs');
      const book = new ExcelJS.Workbook();
      texts.forEach((lines, i) => {
        const sheet = book.addWorksheet(`Page ${selected[i] + 1}`);
        sheet.addRow(['Line', 'Text']); sheet.getColumn(2).width = 100;
        lines.forEach((text, j) => {
          if (text.length > 32767) fail('LIMIT_EXCEEDED', 'A text line exceeds the Excel cell limit.');
          sheet.addRow([j + 1, text]);
        });
      });
      return result(await book.xlsx.writeBuffer(), 'converted.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    }
    const { default: PptxGenJS } = await import('pptxgenjs');
    const deck = new PptxGenJS(); deck.layout = 'LAYOUT_WIDE';
    images.forEach(im => {
      const scale = Math.min(13.333333 / im.width, 7.5 / im.height);
      const w = im.width * scale, h = im.height * scale;
      deck.addSlide().addImage({ data: `image/png;base64,${im.bytes.toString('base64')}`, x: (13.333333 - w) / 2, y: (7.5 - h) / 2, w, h });
    });
    return result(await deck.write({ outputType: 'uint8array', compression: true }), 'converted.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
  } finally { await task.destroy(); }
}

try { parentPort.postMessage({ result: await run(workerData) }); }
catch (error) {
  parentPort.postMessage({ error: { code: error instanceof PdfEngineError ? error.code : 'CONVERSION_FAILED',
    message: error instanceof PdfEngineError ? error.message : 'Document conversion failed; no output produced.' } });
}


