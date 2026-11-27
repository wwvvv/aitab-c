import {createHash,randomUUID} from 'node:crypto';
import {session,guardedBatch,fail} from './security.mjs';
import {readCookie,validCSRF} from '../../webos/ddli-api/src/lib/contracts.mjs';
import {createLegacyUserFileReader} from './legacy-user-files.mjs';

const purposes=new Set(['wallpaper','icon','component','book','file']);
const systemPurposes="'wallpaper','icon','component','book'";
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const metadata=row=>({key:row.storage_key,size:row.size,uploaded:new Date(row.created_at),httpEtag:'"'+JSON.parse(row.manifest).sha256+'"',httpMetadata:{contentType:row.content_type,cacheControl:'private,no-store'},writeHttpMetadata(headers){headers.set('Content-Type',row.content_type);headers.set('Cache-Control','private,no-store');}});

export function createUserFiles({db,env}){
 function bucket(){if(!env.PRIVATE_FILES)throw fail(503,'系统存储未绑定');return env.PRIVATE_FILES;}
 function manifest(row){
  const value=JSON.parse(row.manifest);
  if(row.provider!=='r2'||value.version!==2)throw fail(409,'文件尚未迁移至系统存储');
  if(!/^(?:system\/[a-f0-9-]{36}\/[a-f0-9-]{36}|books\/cas\/[a-f0-9]{64})$/.test(value.key)||!/^[a-f0-9]{64}$/.test(value.sha256))throw fail(503,'系统文件索引无效');
  return value;
 }
 async function store(row,bytes){
  const sha256=hash(bytes),key=row.purpose==='book'?'books/cas/'+sha256:'system/'+row.owner_id+'/'+row.id;
  const existing=row.purpose==='book'?await bucket().head(key):null;
  if(existing){
   if(existing.size!==bytes.byteLength||existing.customMetadata?.sha256!==sha256)throw fail(502,'系统文件完整性检查失败');
  }else{
   const written=await bucket().put(key,bytes,{sha256,httpMetadata:{contentType:row.content_type,cacheControl:'private,no-store'},customMetadata:{sha256}});
   if(!written||written.size!==bytes.byteLength)throw fail(502,'系统文件写入失败');
  }
  return {version:2,key,sha256};
 }
 function scope({ownerId,purpose,name}){
  if(!uuid.test(ownerId||'')||!purposes.has(purpose))throw fail(400,'文件归属无效');
  const find=key=>db.prepare('SELECT * FROM stored_objects WHERE storage_key=? AND owner_id=? AND purpose=?').bind(key,ownerId,purpose).first();
  async function put(key,body,{httpMetadata={}}={}){
   bucket();if(typeof key!=='string'||!key.length||key.length>2048)throw fail(400,'文件路径无效');
   const owner=await db.prepare('SELECT username FROM members WHERE id=? AND disabled=0').bind(ownerId).first();if(!owner)throw fail(401);
   if(await find(key))throw fail(409,'文件路径已存在');
   const bytes=body instanceof ReadableStream?new Uint8Array(await new Response(body).arrayBuffer()):body instanceof ArrayBuffer?new Uint8Array(body):body;
   if(!bytes||!Number.isSafeInteger(bytes.byteLength)||bytes.byteLength>32*1024*1024)throw fail(413,'系统文件过大');
   const row={id:randomUUID(),storage_key:key,owner_id:ownerId,purpose,content_type:httpMetadata.contentType||'application/octet-stream',created_at:Date.now(),size:bytes.byteLength};
   try{await db.prepare("INSERT INTO stored_objects(id,storage_key,owner_id,owner_name,purpose,name,content_type,provider,manifest,status,created_at) VALUES(?,?,?,?,?,?,?,'r2','{}','uploading',?)").bind(row.id,key,ownerId,owner.username,purpose,(name||key.split('/').at(-1)).slice(0,255),row.content_type,row.created_at).run();}catch(error){if(/UNIQUE/.test(String(error)))throw fail(409,'文件正在处理');throw error;}
   try{
    row.manifest=JSON.stringify(await store(row,bytes));
    const saved=await db.prepare("UPDATE stored_objects SET manifest=?,size=?,status='ready' WHERE id=? AND status='uploading' RETURNING id").bind(row.manifest,row.size,row.id).first();
    if(!saved)throw fail(409,'文件状态已变化');return metadata(row);
   }catch(error){await db.prepare("UPDATE stored_objects SET status='failed' WHERE id=? AND status='uploading'").bind(row.id).run();throw error;}
  }
  return {
   put,
   async get(key){const row=await find(key);if(!row||row.status!=='ready')return null;return read(row);},
   async head(key){const row=await find(key);if(!row||row.status!=='ready')return null;manifest(row);return metadata(row);},
   async delete(keys){for(const key of Array.isArray(keys)?keys:[keys])await db.prepare("UPDATE stored_objects SET status='removed',removed_at=COALESCE(removed_at,?) WHERE storage_key=? AND owner_id=? AND purpose=? AND status='ready'").bind(Date.now(),key,ownerId,purpose).run();},
   async purge(key){
    const row=await find(key);if(!row)return;
    if(row.provider!=='r2')throw fail(409,'旧文件须先迁移');
    // Shared immutable books can have concurrent references. Retain CAS bytes;
    // only exclusive, unpublished upload objects are physically purged here.
    const value=JSON.parse(row.manifest),objectKey=value.key||'system/'+ownerId+'/'+row.id;
    if(!objectKey.startsWith('books/cas/'))await bucket().delete(objectKey);
    await db.prepare('DELETE FROM stored_objects WHERE id=? AND owner_id=?').bind(row.id,ownerId).run();
   }
  };
 }
 async function read(row){
  const value=manifest(row),object=await bucket().get(value.key);
  if(!object||object.size!==row.size||object.customMetadata?.sha256!==value.sha256)throw fail(502,'系统文件暂时不可用');
  return {...metadata(row),body:object.body,arrayBuffer:()=>object.arrayBuffer()};
 }
 async function adminList(token,params){
  await session(db,token,{admin:true});const page=Number(params.get('page')||1),pageSize=Number(params.get('pageSize')||50),owner=params.get('owner')||'',purpose=params.get('purpose')||'',search=params.get('search')||'';
  if(!Number.isSafeInteger(page)||page<1||page>1000000||!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>100||owner.length>120||search.length>200||purpose&&!purposes.has(purpose))throw fail(400);
  const where="o.status IN ('ready','removed') AND (?='' OR o.owner_id=?) AND (?='' OR o.purpose=?) AND (?='' OR instr(lower(o.name),lower(?))>0 OR instr(lower(o.owner_name),lower(?))>0)",args=[owner,owner,purpose,purpose,search,search,search];
  const result=await guardedBatch(db,token,[db.prepare('SELECT count(*) AS total FROM stored_objects o WHERE '+where).bind(...args),db.prepare('SELECT o.* FROM stored_objects o WHERE '+where+' ORDER BY o.created_at DESC,o.id LIMIT ? OFFSET ?').bind(...args,pageSize,(page-1)*pageSize)],{admin:true});
  return {items:result[1].results.map(r=>({id:r.id,ownerId:r.owner_id,username:r.owner_name,name:r.name,purpose:r.purpose,provider:r.provider,contentType:r.content_type,size:r.size,status:r.status,createdAt:new Date(r.created_at).toISOString(),removedAt:r.removed_at?new Date(r.removed_at).toISOString():null,url:'/dtab/admin/files/'+r.id+'/content'})),total:result[0].results[0].total,page,pageSize};
 }
 async function migrateToR2(token){
  await session(db,token,{admin:true});bucket();let migrated=0;
  const legacy=createLegacyUserFileReader(env);
  const rows=(await db.prepare("SELECT * FROM stored_objects WHERE provider='imgbed' AND status IN ('ready','removed') AND owner_id IS NOT NULL AND purpose IN ("+systemPurposes+")").all()).results;
  for(const row of rows){
   const bytes=await legacy.read(row),value=await store(row,bytes),object=await bucket().get(value.key);
   if(!object||hash(new Uint8Array(await object.arrayBuffer()))!==value.sha256)throw fail(502,'迁移校验失败，源文件已保留');
   const result=await db.prepare("UPDATE stored_objects SET provider='r2',manifest=? WHERE id=? AND provider='imgbed' AND manifest=?").bind(JSON.stringify(value),row.id,row.manifest).run();
   if(result.meta.changes)migrated++;
  }
  const assets=(await db.prepare("SELECT * FROM assets WHERE status='ready' AND owner_id IS NOT NULL").all()).results;
  const books=(await db.prepare("SELECT * FROM reader_books WHERE status='ready'").all()).results;
  const copy=async(ownerId,purpose,name,key,source,contentType)=>{
   if(await db.prepare('SELECT id FROM stored_objects WHERE storage_key=?').bind(key).first())return;
   const object=await source.get(key);if(!object)throw fail(502,'旧系统文件缺失，迁移已停止');
   const bytes=new Uint8Array(await object.arrayBuffer()),target=scope({ownerId,purpose,name});
   await target.put(key,bytes,{httpMetadata:{contentType}});
   const saved=await target.get(key);if(!saved||hash(new Uint8Array(await saved.arrayBuffer()))!==hash(bytes))throw fail(502,'迁移校验失败，源文件已保留');
   migrated++;
  };
  for(const asset of assets)for(const [key,type] of [[asset.remote_path,'image/'+(asset.remote_path.endsWith('.jpg')?'jpeg':asset.remote_path.split('.').at(-1))],[asset.thumb_path,'image/webp']])await copy(asset.owner_id,asset.purpose,asset.name,key,env.PUBLIC_FILES,type);
  for(const book of books)await copy(book.owner_id,'book',book.title+'.'+book.format,book.object_key,env.PRIVATE_FILES,book.format==='epub'?'application/epub+zip':'text/plain');
  return {migrated,originalCopiesRetained:true};
 }
 function csrf(request,token){if(request.headers.get('origin')!==env.APP_ORIGIN||request.headers.get('x-dtab-client')!=='newtab-v1'||!validCSRF(request.headers.get('x-dtab-csrf'),token,env.CSRF_SECRET))throw fail(403);}
 async function handle(request){
  const url=new URL(request.url),path=url.pathname,token=readCookie(request.headers,'ddli_web_token');
  if(path==='/dtab/admin/files/migrate-to-r2'){
   if(request.method!=='POST')throw fail(405);csrf(request,token);
   return Response.json({code:200,data:await migrateToR2(token)},{headers:{'Cache-Control':'no-store'}});
  }
  if(path==='/dtab/files'){
   const actor=await session(db,token);if(request.method!=='POST')throw fail(405);csrf(request,token);
   if(!/^multipart\/form-data;/i.test(request.headers.get('content-type')||''))throw fail(415);
   const reader=request.body?.getReader();if(!reader)throw fail(400);let size=0;const chunks=[];
   try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>16*1024*1024+65536){await reader.cancel();throw fail(413);}chunks.push(value);}}finally{reader.releaseLock();}
   const form=await new Response(new Blob(chunks),{headers:{'Content-Type':request.headers.get('content-type')}}).formData();
   const file=form.get('file');if(form.getAll('file').length!==1||[...form.keys()].some(key=>key!=='file')||!file||typeof file.arrayBuffer!=='function'||file.size>16*1024*1024||!file.name||file.name.length>255||/[\x00-\x1f\x7f]/.test(file.name))throw fail(400);
   const key='files/'+actor.id+'/'+randomUUID(),store=scope({ownerId:actor.id,purpose:'file',name:file.name});
   await store.put(key,new Uint8Array(await file.arrayBuffer()),{httpMetadata:{contentType:file.type||'application/octet-stream'}});
   const row=await db.prepare('SELECT id,name,size FROM stored_objects WHERE storage_key=? AND owner_id=?').bind(key,actor.id).first();
   return Response.json({code:200,data:{id:row.id,name:row.name,size:row.size,url:'/dtab/files/'+row.id+'/content'}},{headers:{'Cache-Control':'no-store'}});
  }
  const removal=/^\/dtab\/files\/([a-f0-9-]{36})$/.exec(path);
  if(removal){
   if(request.method!=='DELETE')throw fail(405);const actor=await session(db,token);csrf(request,token);
   const row=await db.prepare("SELECT storage_key FROM stored_objects WHERE id=? AND owner_id=? AND purpose='file' AND status='ready'").bind(removal[1],actor.id).first();if(!row)throw fail(404);
   await scope({ownerId:actor.id,purpose:'file'}).delete(row.storage_key);
   return Response.json({code:200,data:{removed:true}},{headers:{'Cache-Control':'no-store'}});
  }
  if(path==='/dtab/admin/files'){if(request.method!=='GET')throw fail(405);return Response.json({code:200,data:await adminList(token,url.searchParams)},{headers:{'Cache-Control':'no-store'}});}
  const match=/^\/dtab\/(admin\/)?files\/([a-f0-9-]{36})\/content$/.exec(path);if(!match)throw fail(404);if(!['GET','HEAD'].includes(request.method))throw fail(405);
  const admin=!!match[1],actor=await session(db,token,{admin}),row=await db.prepare('SELECT * FROM stored_objects WHERE id=?').bind(match[2]).first();
  if(!row||!['ready','removed'].includes(row.status)||!admin&&(row.owner_id!==actor.id||row.status!=='ready'))throw fail(404);
  manifest(row);
  const object=request.method==='HEAD'?metadata(row):await read(row),inline=/^image\/(?:png|jpeg|gif|webp|avif)$/i.test(row.content_type),headers=new Headers({'Content-Type':row.content_type,'Content-Length':String(row.size),'Cache-Control':'private,no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; sandbox",'Content-Disposition':inline?'inline':"attachment; filename*=UTF-8''"+encodeURIComponent(row.name)});return new Response(request.method==='HEAD'?null:object.body,{headers});
 }
 return {scope,adminList,handle};
}
