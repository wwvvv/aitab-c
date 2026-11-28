import test from 'node:test'
import assert from 'node:assert/strict'
import { createComponentHandler } from '../src/component-handler.mjs'
import { csrfFor } from '../../ddli-api/src/lib/contracts.mjs'

const origin = 'https://example.test', csrfSecret = 'fixture-only-'.repeat(4)
const a = 'a'.repeat(32), b = 'b'.repeat(32)
function fixture(options = {}) {
  const sessions = new Map([[a,{user:{id:'alice'}}],[b,{user:{id:'bob'}}]])
  const handler = createComponentHandler({ auth:{session: async token => sessions.get(token)}, origin, csrfSecret,
    operations:['pdf-to-word','pdf-to-images','images-to-pdf','split-pdf','merge-pdf'],
    convert:async () => ({bytes:new Uint8Array([1,2,3]), filename:'result.pdf', contentType:'application/pdf'}), ...options })
  const request = (path, method='GET', body, token=a, extra={}) => {
    const headers = {cookie:`ddli_web_token=${token}`,origin,'x-dtab-client':'newtab-v1','x-dtab-csrf':csrfFor(token,csrfSecret), ...extra}
    if (body && !(body instanceof FormData) && typeof body !== 'string') { headers['content-type']='application/json'; body=JSON.stringify(body) }
    return handler(new Request(origin+'/dtab/components'+path,{method,headers,body}))
  }
  return {handler,request,sessions}
}
function form(type='word', count=1) {
  const data=new FormData(); data.set('type',type)
  for(let i=0;i<count;i++) data.append('file',new Blob(['%PDF-fixture']),`input${i}.pdf`)
  return data
}
async function completed(request,id) {
  for(let n=0;n<100;n++) {
    const response=await request('/pdf/getCovertStatus?taskId='+id), body=await response.json()
    if(body.data!==0) return {response,body}
    await new Promise(resolve=>setTimeout(resolve,2))
  }
  throw Error('Task did not settle')
}
test('authentication is revalidated and writes require all CSRF headers', async t=>{
  const {handler,request,sessions}=fixture(); t.after(()=>handler.close())
  assert.equal((await request('/status','GET',undefined,'invalid')).status,401)
  for(const headers of [{origin:'https://evil.test'},{'x-dtab-client':''},{'x-dtab-csrf':''}])
    assert.equal((await request('/subscribe','POST',{},a,headers)).status,403)
  assert.equal((await request('/status','POST',{})).status,405)
  sessions.delete(a); assert.equal((await request('/status')).status,401)
})
test('billing is explicitly disabled; unsupported conversions never succeed', async t=>{
  const {handler,request}=fixture(); t.after(()=>handler.close())
  const status=await (await request('/status')).json()
  assert.equal(status.data.limits.retentionSeconds,900)
  for(const path of ['/subscriptions','/orders']) {
    const body=await (await request(path)).json(); assert.deepEqual(body.data,[])
    assert.equal(body.billingEnabled,false); assert.equal(body.msg,'AiTab 未开通付费订阅')
  }
  for(const path of ['/subscribe','/pay','/pdf/wordToPdf','/pdf/ocr']) assert.equal((await request(path,'POST',{})).status,501)
  assert.equal((await request('/pdf/pdfConversion','POST',form('excel'))).status,501)
})
test('pending/completion/download/records are owner-scoped and deleted together', async t=>{
  let finish; const {handler,request}=fixture({convert:()=>new Promise(resolve=>{finish=resolve})}); t.after(()=>handler.close())
  const task=(await (await request('/pdf/pdfConversion','POST',form())).json()).data
  assert.equal((await (await request('/pdf/getCovertStatus?taskId='+task)).json()).data,0)
  assert.equal((await request('/pdf/getCovertStatus?taskId='+task,'GET',undefined,b)).status,404)
  finish({bytes:new Uint8Array([7,8]),filename:'converted.docx',contentType:'application/octet-stream'})
  const {body}=await completed(request,task), ref=body.data.postConversionAddress
  assert.match(ref,/^result:/)
  assert.equal((await request('/downloadFile','POST',{fileUrl:ref},b)).status,404)
  const url=(await (await request('/downloadFile','POST',{fileUrl:ref,fileName:'a.docx'})).json()).data
  const download=await request(url.replace('/dtab/components',''))
  assert.equal(download.headers.get('cache-control'),'no-store'); assert.match(download.headers.get('content-disposition'),/^attachment/)
  assert.deepEqual([...new Uint8Array(await download.arrayBuffer())],[7,8])
  const records=(await (await request('/records/getPage','POST',{page:1,size:10})).json()).data
  assert.equal(records.total,1)
  assert.equal(records.data[0].status,1)
  assert.equal(records.data[0].type,1)
  assert.equal(records.data[0].content,'converted.docx')
  assert.equal((await request('/records/delete','DELETE',{id:task},b)).status,404)
  assert.equal((await request('/records/delete','DELETE',{id:task})).status,200)
  assert.equal((await request(url.replace('/dtab/components',''))).status,404)
})
test('failure is explicit and expiration / close cancel work', async t=>{
  const failed=fixture({convert:async()=>{throw Error('private engine detail')}}); t.after(()=>failed.handler.close())
  const task=(await (await failed.request('/pdf/pdfConversion','POST',form())).json()).data
  const outcome=await completed(failed.request,task)
  assert.equal(outcome.response.status,422); assert.doesNotMatch(JSON.stringify(outcome.body),/private engine/)
  const records=await (await failed.request('/records/getPage','POST',{page:1,size:10})).json()
  assert.equal(records.data.data[0].status,2)
  assert.equal(records.data.data[0].type,1)
  let now=0, aborted=false
  const f=fixture({clock:()=>now,convert:({signal})=>new Promise(()=>{signal.addEventListener('abort',()=>{aborted=true})})})
  t.after(()=>f.handler.close())
  const id=(await (await f.request('/pdf/pdfConversion','POST',form())).json()).data
  now=900001; assert.equal((await f.request('/pdf/getCovertStatus?taskId='+id)).status,404); assert.equal(aborted,true)
  await f.handler.close(); assert.equal((await f.request('/status')).status,503)
})
test('upload handles cannot reference URLs or other owners; bounded multipart', async t=>{
  const {handler,request}=fixture(); t.after(()=>handler.close())
  const id=(await (await request('/uploadFile','POST',form())).json()).data
  assert.match(id,/^upload:/)
  for(const fileUrl of [id,'https://example.test/private']) assert.equal((await request('/pdf/mergeMorePdf','POST',[{fileUrl}],b)).status,404)
  assert.equal((await request('/pdf/mergeMorePdf','POST',[{fileUrl:id,pageRange:'1',password:'fixture'}])).status,501)
  assert.equal((await request('/pdf/mergeMorePdf','POST',[{fileUrl:id,pageRange:'all'}])).status,200)
  assert.equal((await request('/pdf/pdfConversion','POST',form('word',21))).status,413)
  assert.equal((await request('/uploadFile','POST','x',a,{'content-length':String(16*1024*1024+1),'content-type':'multipart/form-data; boundary=x'})).status,413)
})
test('queue has one running job and at most eight waiting; close aborts active work', async t=>{
  let calls=0, aborted=false
  const f=fixture({convert:({signal})=>{calls++;signal.addEventListener('abort',()=>{aborted=true});return new Promise(()=>{})}})
  t.after(()=>f.handler.close())
  for(let n=0;n<9;n++) assert.equal((await f.request('/pdf/pdfConversion','POST',form())).status,200)
  assert.equal(calls,1)
  assert.equal((await f.request('/pdf/pdfConversion','POST',form())).status,429)
  await f.handler.close(); assert.equal(aborted,true)
  assert.equal((await f.request('/records/getPage','POST',{page:1,size:10})).status,503)
})
test('disabled sessions are rejected on poll and download; expiration removes every handle', async t=>{
  let now=1
  const f=fixture({clock:()=>now});t.after(()=>f.handler.close())
  const upload=(await (await f.request('/uploadFile','POST',form())).json()).data
  const task=(await (await f.request('/pdf/pdfConversion','POST',form())).json()).data
  const {body}=await completed(f.request,task)
  const url=(await (await f.request('/downloadFile','POST',{fileUrl:body.data.postConversionAddress})).json()).data.replace('/dtab/components','')
  f.sessions.get(a).user.disabled=true
  assert.equal((await f.request('/pdf/getCovertStatus?taskId='+task)).status,401)
  assert.equal((await f.request(url)).status,401)
  f.sessions.get(a).user.disabled=false;now+=900001
  assert.equal((await f.request(url)).status,404)
  assert.equal((await f.request('/pdf/mergeMorePdf','POST',[{fileUrl:upload}])).status,404)
  assert.equal((await (await f.request('/records/getPage','POST',{page:1,size:10})).json()).data.total,0)
})
test('chunked oversized bodies are stopped before multipart parse; metadata has a bound', async t=>{
  const f=fixture();t.after(()=>f.handler.close())
  let cancelled=false
  const stream=new ReadableStream({pull(controller){controller.enqueue(new Uint8Array(1024*1024))},cancel(){cancelled=true}})
  const response=await f.handler(new Request(origin+'/dtab/components/uploadFile',{method:'POST',duplex:'half',body:stream,
    headers:{cookie:`ddli_web_token=${a}`,origin,'x-dtab-client':'newtab-v1','x-dtab-csrf':csrfFor(a,csrfSecret),'content-type':'multipart/form-data; boundary=x'}}))
  assert.equal(response.status,413);assert.equal(cancelled,true)
  for(let n=0;n<32;n++) assert.equal((await f.request('/uploadFile','POST',form())).status,200)
  assert.equal((await f.request('/uploadFile','POST',form())).status,429)
})
test('60-second deadline produces an explicit polling error', async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  let aborted=false
  const f=fixture({convert:({signal})=>{signal.addEventListener('abort',()=>{aborted=true});return new Promise(()=>{})}})
  t.after(()=>f.handler.close())
  const task=(await (await f.request('/pdf/pdfConversion','POST',form())).json()).data
  t.mock.timers.tick(60001)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(aborted,true)
  assert.equal((await f.request('/pdf/getCovertStatus?taskId='+task)).status,408)
})
test('all exposed helper operations map to the actual engine names', async t=>{
  const seen=[]
  const f=fixture({operations:['pdf-to-word','pdf-to-excel','pdf-to-ppt','pdf-to-images','images-to-pdf','split-pdf','merge-pdf','compress-pdf'],
    convert:async input=>{seen.push({operation:input.operation,count:input.files.length});return {bytes:new Uint8Array([1]),filename:'output.bin'}}})
  t.after(()=>f.handler.close())
  for(const [path,type,count,operation] of [
    ['/pdf/pdfConversion','word',1,'pdf-to-word'],['/pdf/pdfConversion','excel',1,'pdf-to-excel'],
    ['/pdf/pdfConversion','ppt',1,'pdf-to-ppt'],['/pdf/pdfConversionImage','',1,'pdf-to-images'],
    ['/pdf/imageToPdfConversion','',2,'images-to-pdf'],['/pdf/splitPdf','',1,'split-pdf'],
  ]) {
    const response=await f.request(path,'POST',form(type,count));assert.equal(response.status,200)
    const task=(await response.json()).data;assert.equal((await completed(f.request,task)).response.status,200)
    assert.deepEqual(seen.at(-1),{operation,count})
  }
  const status=await (await f.request('/status')).json()
  assert.equal(status.data.operations.includes('compress-pdf'),false,'Do not advertise engine-only operations without a helper route')
})
test('native conversion options reach the engine instead of being silently discarded', async t=>{
  const seen=[]
  const f=fixture({convert:async input=>{seen.push(input.options);return {bytes:new Uint8Array([1]),filename:'output.bin'}}})
  t.after(()=>f.handler.close())
  for(const [path,fields,expected] of [
    ['/pdf/pdfConversion',{type:'word',layout:'1',pageRange:'2-3'},{pageRange:'2-3'}],
    ['/pdf/pdfConversionImage',{imageFormat:'jpg',dpi:'200',pageRange:'0-0',isMerge:'false'},{imageFormat:'jpg',dpi:200,pageRange:'0-0'}],
    ['/pdf/splitPdf',{pageRanges:'1-2,3-4'},{splitRanges:'1-2,3-4'}],
  ]) {
    const data=form();for(const [key,value]of Object.entries(fields))data.set(key,value)
    const task=(await (await f.request(path,'POST',data)).json()).data
    assert.equal((await completed(f.request,task)).response.status,200)
    assert.deepEqual(seen.at(-1),expected)
  }
  const unsupported=form();unsupported.set('layout','2')
  assert.equal((await f.request('/pdf/pdfConversion','POST',unsupported)).status,501)
})

test('invalid or oversized converter output is not published', async t=>{
  for(const bytes of [new Uint8Array(0),new Uint8Array(15*1024*1024+1)]) {
    const f=fixture({convert:async()=>({bytes,filename:'invalid.pdf'})});t.after(()=>f.handler.close())
    const task=(await (await f.request('/pdf/pdfConversion','POST',form())).json()).data
    assert.equal((await completed(f.request,task)).response.status,413)
    assert.equal((await f.request('/downloadFile','POST',{fileUrl:'https://example.test/a.pdf'})).status,404)
  }
})


test('OCR polling returns owner-only text while history rows remain metadata-only',async t=>{
 const text='中文 OCR <script>not executable</script>\nsecond line';let seen=[];
 const f=fixture({operations:['image-ocr'],convert:async input=>{seen.push(input.operation);return {bytes:new TextEncoder().encode(text),filename:'recognized.txt',contentType:'text/plain; charset=utf-8'};}});t.after(()=>f.handler.close());
 const ids=[];
 for(let n=0;n<2;n++){
  const form=new FormData();form.set('file',new Blob(['synthetic image']),'input.png');
  const response=await f.request('/pdf/ocrImage','POST',form);assert.equal(response.status,200);const id=(await response.json()).data;ids.push(id);
  const result=await completed(f.request,id);assert.equal(result.body.data.type,2);assert.equal(result.body.data.content,text);assert.equal(result.body.data.conversionType,'OCR识别');
  assert.equal((await f.request('/pdf/getCovertStatus?taskId='+id,'GET',undefined,b)).status,404);
  const fileUrl=(await (await f.request('/downloadFile','POST',{fileUrl:result.body.data.postConversionAddress})).json()).data;
  const download=await f.request(fileUrl.replace('/dtab/components',''));assert.equal(download.headers.get('content-type'),'text/plain; charset=utf-8');assert.equal(await download.text(),text);
 }
 assert.deepEqual(seen,['image-ocr','image-ocr']);
 const rows=(await (await f.request('/records/getPage','POST',{})).json()).data.data;
 assert.equal(rows.length,2);assert.ok(rows.every(row=>row.type===2&&row.content===''));
 assert.equal((await f.request('/records/delete','DELETE',{id:ids[0]})).status,200);
 assert.equal((await f.request('/pdf/getCovertStatus?taskId='+ids[0])).status,404);
});

test('OCR rejects malformed UTF-8, blank text and JSON-expanding output without publishing results',async t=>{
 for(const bytes of [new Uint8Array([255]),new TextEncoder().encode('   '),new TextEncoder().encode('\u0001'.repeat(160000))]){
  const f=fixture({operations:['image-ocr'],convert:async()=>({bytes,filename:'recognized.txt'})});t.after(()=>f.handler.close());
  const form=new FormData();form.set('file',new Blob(['fixture']),'input.png');
  const id=(await (await f.request('/pdf/ocrImage','POST',form)).json()).data;
  const result=await completed(f.request,id);assert.ok([413,422].includes(result.response.status));
  const rows=(await (await f.request('/records/getPage','POST',{})).json()).data.data;assert.equal(rows[0].postConversionAddress,'');
 }
});

test('OCR uses existing expiration and active cancellation without retaining output',async t=>{
 let now=0,aborted=false;
 const f=fixture({clock:()=>now,operations:['image-ocr'],convert:({signal})=>new Promise(()=>signal.addEventListener('abort',()=>{aborted=true}))});t.after(()=>f.handler.close());
 const form=new FormData();form.set('file',new Blob(['fixture']),'input.bmp');
 const id=(await (await f.request('/pdf/ocrImage','POST',form)).json()).data;
 now=900001;assert.equal((await f.request('/pdf/getCovertStatus?taskId='+id)).status,404);assert.equal(aborted,true);
});
