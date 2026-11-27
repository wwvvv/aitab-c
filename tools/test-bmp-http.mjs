import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {convertPdf} from '../source/webos/ddli-lite/tools/pdf-engine/engine.mjs';
const require=createRequire(new URL('../source/webos/ddli-lite/tools/pdf-engine/package.json',import.meta.url));
const {PDFDocument}=require('pdf-lib'),JSZip=require('jszip'),{loadImage,createCanvas}=require('@napi-rs/canvas');
const root=new URL('../',import.meta.url),state=new URL('runtime/history2331/',root),output=new URL('artifacts/itab-2.3.31/',root);
const instance=JSON.parse(await readFile(new URL('instance.json',state),'utf8'));
assert.equal(instance.origin,'http://127.0.0.1:18149');assert.match(instance.database,/^ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$/);
const accounts=JSON.parse(await readFile(new URL('accounts.json',state),'utf8')),origin=instance.origin;
const sessions=[];let task;
async function login(account){
 const r=await fetch(origin+'/dtab/auth/login',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{origin,'content-type':'application/json','x-dtab-client':'newtab-v1'},body:JSON.stringify(account)});
 assert.equal(r.status,200);const data=(await r.json()).data,cookie=r.headers.getSetCookie().find(c=>c.startsWith(instance.cookieName+'=')).split(';')[0];
 const call=async(path,method='GET',body)=>fetch(origin+path,{method,redirect:'error',signal:AbortSignal.timeout(10000),headers:{origin,cookie,'x-dtab-client':'newtab-v1','x-dtab-csrf':data.csrfToken,...(body instanceof FormData?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:body instanceof FormData?body:JSON.stringify(body)})});
 sessions.push(call);return call;
}
try{
 const a=await login(accounts.find(a=>a.username==='historyadmin')),b=await login(accounts.find(a=>a.username==='historyfriend'));
 const width=101,height=60,stride=Math.ceil(width*3/4)*4,bmp=Buffer.alloc(54+stride*height);
 bmp.write('BM');bmp.writeUInt32LE(bmp.length,2);bmp.writeUInt32LE(54,10);bmp.writeUInt32LE(40,14);bmp.writeInt32LE(width,18);bmp.writeInt32LE(height,22);bmp.writeUInt16LE(1,26);bmp.writeUInt16LE(24,28);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++)bmp[54+(height-1-y)*stride+x*3+(y<height/2?2:0)]=255;
 await writeFile(new URL('bmp-browser-fixture.bmp',output),bmp);
 const form=new FormData();form.set('file',new Blob([bmp],{type:'image/bmp'}),'bmp-browser-fixture.bmp');
 const made=await a('/dtab/components/pdf/imageToPdfConversion','POST',form);assert.equal(made.status,200);task=(await made.json()).data;
 assert.equal((await b('/dtab/components/pdf/getCovertStatus?taskId='+task)).status,404);
 let record;const deadline=Date.now()+65000;
 while(Date.now()<deadline){const r=await a('/dtab/components/pdf/getCovertStatus?taskId='+task);assert.equal(r.status,200);const value=(await r.json()).data;if(value!==0){record=value;break}await new Promise(r=>setTimeout(r,200))}
 assert.ok(record);assert.equal(record.status,1);assert.equal(record.type,1);assert.equal(record.content,'converted.pdf');
 const link=await a('/dtab/components/downloadFile','POST',{fileUrl:record.postConversionAddress});assert.equal(link.status,200);
 const path=(await link.json()).data;assert.match(path,/^\/dtab\/components\/files\/[a-f0-9-]+$/);
 assert.equal((await b(path)).status,404);
 const binary=await a(path);assert.equal(binary.status,200);assert.match(binary.headers.get('content-type'),/^application\/pdf/);
 const bytes=new Uint8Array(await binary.arrayBuffer());const pdf=await PDFDocument.load(bytes);
 assert.equal(pdf.getPageCount(),1);assert.deepEqual([pdf.getPage(0).getWidth(),pdf.getPage(0).getHeight()],[width,height]);
 const render=await convertPdf({operation:'pdf-to-images',files:[{name:'result.pdf',bytes}]});
 const zip=await JSZip.loadAsync(render.bytes),png=await zip.file('page-001.png').async('nodebuffer'),image=await loadImage(png);
 const canvas=createCanvas(image.width,image.height),ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
 const top=ctx.getImageData(10,10,1,1).data,bottom=ctx.getImageData(10,image.height-10,1,1).data;
 assert.ok(top[0]>200&&top[2]<50);assert.ok(bottom[2]>200&&bottom[0]<50);
 await writeFile(new URL('bmp-http-result.pdf',output),bytes);await writeFile(new URL('bmp-http-result.png',output),png);
 const report={timestamp:new Date().toISOString(),origin,passed:true,actualHttp:true,actualEngine:true,browserVerified:false,syntheticOnly:true,
  checks:['BMP multipart upload','task polling','other account task 404','authorized PDF binary download','other account download 404','one PDF page 101x60','rendered top red and bottom blue'],pdfBytes:bytes.length};
 await writeFile(new URL('bmp-http.json',output),JSON.stringify(report,null,2));console.log(report);
}finally{
 try{if(task&&sessions[0])assert.equal((await sessions[0]('/dtab/components/records/delete','DELETE',{id:task})).status,200)}
 finally{await Promise.all(sessions.map(async call=>assert.equal((await call('/dtab/auth/logout','POST',{})).status,200)))}
}
