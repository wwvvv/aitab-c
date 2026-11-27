import { randomUUID } from 'node:crypto'
import { Worker } from 'node:worker_threads'
import { readCookie, validCSRF } from '../../ddli-api/src/lib/contracts.mjs'

const MiB = 1024 * 1024, prefix = '/dtab/components'
const limits = Object.freeze({ retentionSeconds:900, maxMemoryBytes:128*MiB, maxUserBytes:48*MiB,
  maxInputBytes:15*MiB, maxOutputBytes:15*MiB, maxFiles:20, maxPages:50, concurrency:1, maxQueued:8, timeoutSeconds:60 })
const routes = { '/pdf/pdfConversionImage':'pdf-to-images', '/pdf/imageToPdfConversion':'images-to-pdf',
  '/pdf/splitPdf':'split-pdf', '/pdf/mergeMorePdf':'merge-pdf', '/pdf/ocrImage':'image-ocr' }
const implemented = new Set([...Object.values(routes),'pdf-to-word','pdf-to-excel','pdf-to-ppt'])
const reply = (status, data) => Response.json(data, {status,headers:{'Cache-Control':'no-store',
  'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}})
const fail = (status, msg='请求被拒绝') => Object.assign(new Error(msg),{status})
const nameOf = value => String(value || 'document').replace(/[\x00-\x1f\x7f/:\\]/g,'_').slice(0,180)

export function createComponentHandler({ auth, origin, csrfSecret, allowLocal=false, convert, operations, clock=Date.now, cookieName="ddli_web_token" }) {
  const base = new URL(origin)
  if (base.origin !== origin || (base.protocol !== 'https:' && !(allowLocal && base.protocol === 'http:' &&
    ['localhost','127.0.0.1'].includes(base.hostname))) || typeof csrfSecret !== 'string' || csrfSecret.length < 32 ||
    typeof auth?.session !== 'function' || (convert && typeof convert !== 'function') ||
    (operations !== undefined && (!Array.isArray(operations) || operations.some(x=>typeof x!=='string')))) throw Error('Invalid component configuration')
  // All handles and quotas are process-local. No URLs, public directory, or business database.
  const uploads=new Map(), tasks=new Map(), results=new Map(), usage=new Map(), queue=[]
  const readers=new Set(), workers=new Set()
  let total=0, active=0, closed=false, ingesting=false, opsPromise
  const ops = () => opsPromise ||= (operations ? Promise.resolve([...new Set(operations)]) : convert ? Promise.resolve([]) :
    import('../tools/pdf-engine/engine.mjs').then(async module=>[...await module.availableOperations()]).catch(()=>[]))
    .then(values=>values.filter(value=>implemented.has(value)))
  function reserve(owner, bytes) {
    if (closed) throw fail(503)
    if(total+bytes>limits.maxMemoryBytes || (usage.get(owner)||0)+bytes>limits.maxUserBytes) throw fail(413,'临时文件内存配额已满')
    total+=bytes; usage.set(owner,(usage.get(owner)||0)+bytes)
  }
  function release(owner, bytes) {
    total-=bytes; const next=(usage.get(owner)||0)-bytes
    if(next>0) usage.set(owner,next); else usage.delete(owner)
  }
  function remove(map,id) {
    const item=map.get(id); if(!item)return
    map.delete(id); release(item.owner,item.cost); item.bytes=null
  }
  function discard(task) {
    tasks.delete(task.id); task.controller?.abort(); task.files=[]
    const index=queue.indexOf(task); if(index>=0) queue.splice(index,1)
    if(task.cost) {release(task.owner,task.cost);task.cost=0}
    if(task.result) remove(results,task.result)
  }
  function sweep() {
    const now=clock()
    for(const task of tasks.values()) if(task.expires<=now) discard(task)
    for(const [id,item] of uploads) if(item.expires<=now) remove(uploads,id)
    for(const [id,item] of results) if(item.expires<=now) remove(results,id)
  }
  const interval=setInterval(sweep,1000); interval.unref?.()
  function owned(map,id,owner) {
    const item=map.get(id)
    if(!item || item.owner!==owner || item.expires<=clock()) throw fail(404,'文件或任务不存在或已过期')
    return item
  }
  function capacity(owner) {
    if(uploads.size+tasks.size>=256 || [...uploads.values(),...tasks.values()].filter(x=>x.owner===owner).length>=32)
      throw fail(429,'临时记录数量已达上限')
  }
  async function body(request,owner,multipart=false) {
    const max=multipart ? 16*MiB : 64*1024
    const length=request.headers.get('content-length')
    if(length && (!/^\d+$/.test(length) || Number(length)>max)) throw fail(413,'输入过大')
    const type=request.headers.get('content-type')||''
    if(!(multipart ? /^multipart\/form-data;/i : /^application\/json(?:;|$)/i).test(type)) throw fail(415)
    if(!request.body) throw fail(400)
    // Charge both retained chunks and parse/copy space, including chunked requests.
    let budget=0
    const reader=request.body.getReader(); readers.add(reader)
    let timer
    try {
      const chunks=[]; let size=0
      const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>{void reader.cancel().catch(()=>{});reject(fail(408,'读取超时'))},60000)})
      for(;;) {
        const {done,value}=await Promise.race([reader.read(),deadline])
        if(done) break
        size+=value.byteLength
        if(size>max) {await reader.cancel();throw fail(413,'输入过大')}
        try {reserve(owner,2*value.byteLength)} catch(error) {await reader.cancel();throw error}
        budget+=2*value.byteLength
        chunks.push(value)
      }
      if(closed) throw fail(503)
      const bytes=Buffer.concat(chunks,size); chunks.length=0
      return multipart ? await new Response(bytes,{headers:{'content-type':type}}).formData() : JSON.parse(bytes.toString('utf8'))
    } catch(error) {throw error.status ? error : fail(400,'输入格式无效')}
    finally {clearTimeout(timer);readers.delete(reader);reader.releaseLock();release(owner,budget)}
  }
  async function filesFrom(form) {
    const entries=[...form.values()].filter(x=>typeof x==='object' && typeof x.arrayBuffer==='function')
    if(entries.length>limits.maxFiles) throw fail(413,'最多上传 20 个文件')
    if(!entries.length || entries.some(x=>!x.size)) throw fail(400,'缺少文件')
    if(entries.reduce((n,x)=>n+x.size,0)>limits.maxInputBytes) throw fail(413)
    return Promise.all(entries.map(async file=>({name:nameOf(file.name),bytes:new Uint8Array(await file.arrayBuffer())})))
  }
  function workerConvert(input) {
    return new Promise((resolve,reject)=>{
      const worker=new Worker(new URL('./pdf-worker.mjs',import.meta.url),{
        workerData:{operation:input.operation,files:input.files,options:input.options}, stdout:true,stderr:true,
        resourceLimits:{maxOldGenerationSizeMb:64,maxYoungGenerationSizeMb:8,stackSizeMb:4}})
      worker.stdout.resume();worker.stderr.resume()
      workers.add(worker)
      let settled=false
      const done=(error,result)=>{
        if(settled)return;settled=true; input.signal.removeEventListener('abort',abort)
        // Do not start the next worker until the old one has actually terminated.
        worker.terminate().finally(()=>{workers.delete(worker);error?reject(error):resolve(result)})
      }
      const abort=()=>done(fail(408,'转换已取消或超时'))
      input.signal.addEventListener('abort',abort,{once:true})
      if(input.signal.aborted) abort()
      worker.once('message',message=>message.error ? done(Object.assign(fail(message.error.status,'转换失败'),{code:message.error.code})) : done(null,message.result))
      worker.once('error',()=>done(fail(422,'转换失败')))
      worker.once('exit',()=>{if(!settled)done(fail(422,'转换进程已退出'))})
    })
  }
  async function run(task) {
    active++; task.controller=new AbortController(); let timer
    try {
      const aborted=convert ? new Promise((_,reject)=>task.controller.signal.addEventListener('abort',()=>reject(fail(408,'转换已取消或超时')),{once:true})) : null
      timer=setTimeout(()=>task.controller.abort(),60000)
      const work=(convert || workerConvert)({operation:task.operation,files:task.files,options:task.options,signal:task.controller.signal})
      // Injected converters must honor signal. Production uses killable disposable workers.
      const output=await (convert ? Promise.race([work,aborted]) : work)
      if(closed || !tasks.has(task.id)) return
      if(!(output?.bytes instanceof Uint8Array) || !output.bytes.length || output.bytes.byteLength>limits.maxOutputBytes) throw fail(413,'转换结果过大或无效')
      if(task.operation==='image-ocr'){
        let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(output.bytes)}catch{throw fail(422,'识别结果编码无效')}
        if(!text.trim())throw Object.assign(fail(422),{code:'NO_RECOGNIZED_TEXT'})
        if(Buffer.byteLength(JSON.stringify(text))>900000)throw fail(413,'识别结果超过显示限额')
      }
      const id=randomUUID(), cost=output.bytes.byteLength+1024
      reserve(task.owner,cost)
      results.set(id,{id,owner:task.owner,bytes:output.bytes,filename:nameOf(output.filename),
        contentType:task.operation==='image-ocr'?'text/plain; charset=utf-8':typeof output.contentType==='string' && /^[\w.+-]+\/[\w.+-]+$/.test(output.contentType)?output.contentType:'application/octet-stream',
        expires:task.expires,cost})
      task.result=id;task.state='completed'
    } catch(error) {
      if(tasks.has(task.id)) {
        task.state='failed';task.error=[400,408,413,422,501].includes(error.status)?error.status:422
        task.message={INVALID_INPUT:'页码、格式或文件参数无效',ENCRYPTED_PDF:'暂不支持加密 PDF，请使用无密码文件',
          NO_EXTRACTABLE_TEXT:'PDF 没有可提取文字；扫描 PDF 尚不支持自动 OCR',NO_RECOGNIZED_TEXT:'图片中没有识别出文字',OCR_MODELS_UNAVAILABLE:'本地 OCR 模型未就绪',INVALID_IMAGE:'图片格式无效或已损坏',INVALID_PDF:'PDF 文件无效或已损坏',
          LIMIT_EXCEEDED:'文件页数、图像尺寸或结果超过限额',TIMEOUT:'转换超时，请缩小文件后重试',
          UNSUPPORTED_OPERATION:'此转换尚未开放'}[error.code] || '转换失败或超时，请重新提交'
      }
    } finally {
      clearTimeout(timer);task.files=[]
      // Keep only small bounded history metadata, never the input files.
      if(task.cost>1024) {release(task.owner,task.cost-1024);task.cost=1024}
      active--; pump()
    }
  }
  function pump() { if(!closed && active<limits.concurrency && queue.length) void run(queue.shift()) }
  function enqueue(owner,operation,files,type,options={}) {
    capacity(owner)
    if(queue.length>=limits.maxQueued) throw fail(429,'转换队列已满')
    const size=files.reduce((n,x)=>n+x.bytes.byteLength,0)
    if(size>limits.maxInputBytes || files.length>limits.maxFiles) throw fail(413)
    const cost=size+1024; reserve(owner,cost)
    const id=randomUUID(), task={id,owner,operation,files,type,options,sourceFileName:files.map(x=>x.name).join(', ').slice(0,500),
      expires:clock()+900000,created:clock(),cost,state:'pending'}
    tasks.set(id,task);queue.push(task);pump();return id
  }
  function record(task,includeText=false) {
    return {id:task.id,taskId:task.id,postConversionAddress:task.result?'result:'+task.result:'',sourceFileName:task.sourceFileName,
      conversionType:({'pdf-to-word':'PDF转Word','pdf-to-excel':'PDF转Excel','pdf-to-ppt':'PDF转PPT',
        'image-ocr':'OCR识别','pdf-to-images':'PDF转image','images-to-pdf':'image转pdf','merge-pdf':'PDF合并','split-pdf':'PDF拆分'})[task.operation]||task.operation,
      type:task.operation==='image-ocr'?2:1,content:task.operation==='image-ocr'?(includeText&&task.result?Buffer.from(owned(results,task.result,task.owner).bytes).toString('utf8'):''):(task.result?results.get(task.result)?.filename||'':''),createTime:new Date(task.created).toISOString(),
      status:({pending:0,completed:1,failed:2})[task.state],createdAt:task.created,expiresAt:task.expires,...(task.error?{errorCode:task.error}:{})}
  }
  async function handler(request) {
    let ingestion=false
    try {
      if(closed) throw fail(503,'组件服务已关闭')
      sweep()
      const url=new URL(request.url), path=url.pathname.slice(prefix.length)
      if(!url.pathname.startsWith(prefix+'/')) throw fail(404)
      const token=readCookie(request.headers,cookieName), session=await auth.session(token)
      if(!token || typeof session?.user?.id!=='string' || !session.user.id || session.disabled || session.revoked || session.user.disabled ||
        (session.expiresAt!==undefined && session.expiresAt<=clock())) throw fail(401,'请先登录')
      if(closed) throw fail(503)
      const owner=session.user.id
      if(request.method!=='GET' && (request.headers.get('origin')!==origin || request.headers.get('x-dtab-client')!=='newtab-v1' ||
        !validCSRF(request.headers.get('x-dtab-csrf'),token,csrfSecret))) throw fail(403)
      const expected=['/status','/subscriptions','/orders','/pdf/getCovertStatus'].includes(path) || path.startsWith('/files/') ? 'GET' : path==='/records/delete'?'DELETE':'POST'
      if(request.method!==expected) throw fail(405,'请求方法不支持')
      if(request.method==='POST' && (path==='/uploadFile' || path.startsWith('/pdf/'))) {
        // Keep parse-to-enqueue temporary copies bounded across concurrent submissions.
        if(ingesting) throw fail(429,'正在接收文件，请稍后重试')
        ingesting=true;ingestion=true
      }
      if(path==='/status') return reply(200,{code:200,data:{billingEnabled:false,mode:'local-tools',operations:await ops(),limits,
        history:'15 分钟进程内临时记录，重启即清空，非永久历史'}})
      if(['/subscriptions','/orders'].includes(path)) return reply(200,{code:200,data:[],msg:'AiTab 未开通付费订阅',billingEnabled:false})
      if(['/subscribe','/pay'].includes(path)) return reply(501,{code:501,msg:'AiTab 未开通付费订阅',billingEnabled:false})
      if(path==='/pdf/getCovertStatus') {
        const task=owned(tasks,url.searchParams.get('taskId'),owner)
        if(task.state==='failed') return reply(task.error,{code:task.error,msg:task.message,data:{status:'failed',taskId:task.id}})
        return reply(200,{code:200,data:task.state==='pending'?0:record(task,true)})
      }
      if(path.startsWith('/files/')) {
        const result=owned(results,path.slice(7),owner)
        // Stream the retained buffer, rather than cloning it for each download.
        const bytes=result.bytes
        const stream=new ReadableStream({start(controller){controller.enqueue(bytes);controller.close()}})
        return new Response(stream,{headers:{'Content-Type':result.contentType,'Content-Length':String(bytes.byteLength),'Content-Disposition':`attachment; filename="download"; filename*=UTF-8''${encodeURIComponent(result.filename.toWellFormed())}`,
          'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}})
      }
      if(path==='/downloadFile') {
        const input=await body(request,owner)
        if(typeof input?.fileUrl!=='string' || !input.fileUrl.startsWith('result:')) throw fail(404)
        const result=owned(results,input.fileUrl.slice(7),owner)
        return reply(200,{code:200,data:prefix+'/files/'+result.id})
      }
      if(path==='/records/getPage') {
        const input=await body(request,owner), page=input?.page??1, size=input?.size??10
        if(!Number.isInteger(page)||page<1||!Number.isInteger(size)||size<1||size>100) throw fail(400)
        const items=[...tasks.values()].filter(x=>x.owner===owner).reverse()
        return reply(200,{code:200,data:{total:items.length,data:items.slice((page-1)*size,page*size).map(task=>record(task))}})
      }
      if(path==='/records/delete') {
        const input=await body(request,owner);discard(owned(tasks,input?.id,owner));return reply(200,{code:200,data:true})
      }
      if(path==='/uploadFile') {
        capacity(owner)
        const files=await filesFrom(await body(request,owner,true))
        if(files.length!==1) throw fail(400,'每次上传一个文件')
        capacity(owner)
        const id=randomUUID(), cost=files[0].bytes.byteLength+1024;reserve(owner,cost)
        uploads.set(id,{...files[0],owner,cost,expires:clock()+900000});return reply(200,{code:200,data:'upload:'+id})
      }
      if(path==='/pdf/pdfConversion' || routes[path]) {
        let operation=routes[path], files, type, options={}
        const supported=await ops()
        if(operation && !supported.includes(operation)) throw fail(501,'当前不支持此转换')
        if(path==='/pdf/mergeMorePdf') {
          const input=await body(request,owner)
          if(!Array.isArray(input)||!input.length) throw fail(400)
          if(input.length>20) throw fail(413)
          options.ranges=[]
          files=input.map(item=>{
            if(typeof item?.fileUrl!=='string'||!item.fileUrl.startsWith('upload:')) throw fail(404)
            const file=owned(uploads,item.fileUrl.slice(7),owner)
            if(item.password) throw fail(501,'暂不支持带密码的合并')
            if(item.pageRange && (typeof item.pageRange!=='string' || item.pageRange.length>32)) throw fail(400,'页码参数无效')
            options.ranges.push(item.pageRange || 'all')
            return {name:file.name,bytes:file.bytes}
          })
        } else {
          const form=await body(request,owner,true);type=form.get('type')||''
          if(path==='/pdf/pdfConversion') operation={word:'pdf-to-word',excel:'pdf-to-excel',ppt:'pdf-to-ppt'}[type]
          if(!operation || !supported.includes(operation)) throw fail(501,'当前不支持此转换')
          if(form.get('password')) throw fail(501,'暂不支持加密 PDF')
          if(form.get('layout') && form.get('layout')!=='1') throw fail(501,'当前 Word/Excel 为文字导出，不支持版式重建')
          if(operation==='pdf-to-images' && form.get('isMerge') && form.get('isMerge')!=='false') throw fail(501,'当前图片按页导出 ZIP')
          for(const [field,key] of [['pageRange','pageRange'],['pageRanges','splitRanges'],['imageFormat','imageFormat']]) {
            const value=form.get(field)
            if(value!==null && value!=='') {
              if(typeof value!=='string' || value.length>1024) throw fail(400,'转换参数无效')
              options[key]=value
            }
          }
          if(form.get('dpi')) options.dpi=Number(form.get('dpi'))
          files=await filesFrom(form)
          if(!['images-to-pdf','merge-pdf'].includes(operation) && files.length!==1) throw fail(400,'此操作只接受一个文件')
        }
        return reply(200,{code:200,data:enqueue(owner,operation,files,type||operation,options)})
      }
      if(path.startsWith('/pdf/')) throw fail(501,'当前不支持此转换')
      throw fail(404)
    } catch(error) {
      const status=[400,401,403,404,405,408,413,415,422,429,501,503].includes(error.status)?error.status:502
      return reply(status,{code:status,msg:status===502?'组件服务暂不可用':error.message||'请求被拒绝'})
    } finally {if(ingestion) ingesting=false}
  }
  handler.close=async()=>{
    closed=true;clearInterval(interval)
    for(const task of tasks.values()) discard(task)
    for(const id of uploads.keys()) remove(uploads,id)
    for(const id of results.keys()) remove(results,id)
    await Promise.allSettled([...readers].map(reader=>reader.cancel()).concat([...workers].map(worker=>worker.terminate())))
  }
  handler.handler=handler
  return handler
}
