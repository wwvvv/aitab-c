// Synthetic inputs only. This prepares acceptance data; it does not convert to PDF.
import {createRequire} from 'node:module';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const require=createRequire(new URL('../source/webos/ddli-lite/tools/pdf-engine/package.json',import.meta.url));
const {Document,Paragraph,Packer}=require('docx');
const ExcelJS=require('exceljs'),PptxGenJS=require('pptxgenjs'),JSZip=require('jszip');
const directory=new URL('../artifacts/office-fixtures/',import.meta.url);
await mkdir(directory,{recursive:true});
const text=['DDLI Office 2331 - page one','中文转换验收：第一部分。','DDLI Office 2331 - page two','第二部分：内容不能丢失。'];
const doc=new Document({sections:[{children:[new Paragraph(text[0]),new Paragraph(text[1]),new Paragraph({text:text[2],pageBreakBefore:true}),new Paragraph(text[3])]}]});
const book=new ExcelJS.Workbook();
const sheet=book.addWorksheet('数据',{pageSetup:{paperSize:9,orientation:'portrait',fitToPage:true,fitToWidth:1,fitToHeight:1}});
sheet.columns=[{width:36},{width:20}];
sheet.addRows([['DDLI Office 2331','金额'],['中文项目甲',120],['中文项目乙',80],['合计',{formula:'SUM(B2:B3)',result:200}]]);
book.addWorksheet('第二页',{pageSetup:{paperSize:9}}).addRow(['DDLI second sheet','第二张工作表']);
const deck=new PptxGenJS();deck.layout='LAYOUT_WIDE';
for(let i=0;i<2;i++){
 const slide=deck.addSlide();
 slide.addText(text[i*2],{x:1,y:1,w:11,h:1,fontSize:28});
 slide.addText(text[i*2+1],{x:1,y:3,w:11,h:1,fontSize:24});
}
const outputs=[['acceptance.docx',await Packer.toBuffer(doc)],['acceptance.xlsx',Buffer.from(await book.xlsx.writeBuffer())],['acceptance.pptx',Buffer.from(await deck.write({outputType:'uint8array',compression:true}))]];
const records=[];
for(const [name,bytes] of outputs){
 await writeFile(new URL(name,directory),bytes);
 const saved=await readFile(new URL(name,directory));assert.deepEqual(saved,bytes);
 const zip=await JSZip.loadAsync(saved);assert.ok(zip.file('[Content_Types].xml'));
 if(name.endsWith('.docx')){
  const xml=await zip.file('word/document.xml').async('string');
  for(const value of text)assert.ok(xml.includes(value));assert.ok(xml.includes('pageBreakBefore'));
 }else if(name.endsWith('.xlsx')){
  const reopened=new ExcelJS.Workbook();await reopened.xlsx.load(saved);
  assert.equal(reopened.worksheets.length,2);assert.equal(reopened.getWorksheet('数据').getCell('B4').value.result,200);
  assert.equal(reopened.getWorksheet('数据').getCell('A2').value,'中文项目甲');
 }else{
  for(let i=0;i<2;i++){
   const xml=await zip.file(`ppt/slides/slide${i+1}.xml`).async('string');
   assert.ok(xml.includes(text[i*2]));assert.ok(xml.includes(text[i*2+1]));
  }
 }
 records.push({name,bytes:saved.length,sha256:createHash('sha256').update(saved).digest('hex')});
}
const report={timestamp:new Date().toISOString(),syntheticOnly:true,inputReopenVerified:true,pdfConversionTested:false,legacyFormatsPrepared:false,records,
 expected:{docx:{pages:2,text},xlsx:{sheets:2,sum:200,contains:['中文项目甲','中文项目乙','第二张工作表']},pptx:{pages:2,text}}};
await writeFile(new URL('manifest.json',directory),JSON.stringify(report,null,2));
console.log(JSON.stringify({inputReopenVerified:true,pdfConversionTested:false,records},null,2));
