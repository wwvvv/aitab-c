import {randomUUID} from 'node:crypto';
import {session,guardedBatch,fail} from './security.mjs';
import {thumbnail,MAX_IMAGE_PIXELS} from './images.mjs';
import {referenceStores} from './file-references.mjs';
import {createUserFiles} from './user-files.mjs';
import {readCookie} from '../../webos/ddli-api/src/lib/contracts.mjs';

const maxFileBytes=14*1024*1024;
const n=(v,d,max)=>{if(v===null||v===undefined||v==='')return d;if(!/^[1-9]\d*$/.test(String(v))||!Number.isSafeInteger(Number(v))||Number(v)>max)throw fail(400,'分页参数无效');return Number(v);};
const text=(v,max=200)=>{if(v==null)return '';if(typeof v!=='string'||v.length>max||/[\x00-\x1f\x7f]/.test(v))throw fail(400,'文字参数无效');return v;};
const validId=id=>{if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))throw fail(400,'素材编号无效');return id;};
const purpose=v=>{if(!['wallpaper','icon','component'].includes(v))throw fail(400,'素材用途无效');return v;};
const dto=(r,references=[])=>({id:r.id,name:r.name,purpose:r.purpose,width:r.width,height:r.height,size:r.size,url:r.url,thumbUrl:r.thumb_url,createdAt:new Date(r.created_at).toISOString(),favorite:!!r.favorite,status:r.status,inUse:references.length>0,references});
const refSql=(table,expression)=>`EXISTS(SELECT 1 FROM ${table} WHERE instr(${expression},?)>0 OR instr(${expression},?)>0)`;
const noReferences=referenceStores.map(([t,e])=>'NOT '+refSql(t,e)).join(' AND ');
const bindings=row=>referenceStores.flatMap(()=>[row.url,row.thumb_url]);
const fileError=error=>{if(/SYSTEM_WALLPAPER_SLOTS/.test(error.message))return fail(409,'壁纸数量已达上限');if(/ASSET_REFERENCE_UNAVAILABLE/.test(error.message))return fail(409,'素材不可用或正在删除');if(/file_state_conflict/.test(error.message))return fail(409,'文件操作状态已变化，请刷新');return error;};

export async function createFileServices({db,env,origin}){
 const config=await db.prepare('SELECT * FROM asset_settings WHERE singleton=1').first();
 if(!config)throw fail(503,'文件存储尚未初始化');
 const base=origin;
 if(new URL(base).origin!==base||base.length>100)throw Error('Invalid main origin');
 const bucket=env.PRIVATE_FILES,userFiles=createUserFiles({db,env});let enabled=!!config.enabled;
 const scope=(ownerId,purpose,name)=>userFiles.scope({ownerId,purpose,name});
 async function refs(row){const results=await db.prepare('SELECT '+referenceStores.map(([t,e],i)=>refSql(t,e)+' AS r'+i).join(',')).bind(...bindings(row)).first();return [...new Set(referenceStores.filter((_,i)=>results['r'+i]).map(x=>x[2]))];}
 async function usage(owner){const r=await db.prepare("SELECT COALESCE((SELECT sum(size+thumb_size) FROM assets WHERE owner_id=? AND status<>'deleted'),0)+COALESCE((SELECT sum(reserved_bytes) FROM asset_uploads WHERE owner_id=?),0) AS bytes,(SELECT count(*) FROM assets WHERE owner_id=? AND status<>'deleted') AS files").bind(owner,owner,owner).first();return {...r,maxFileBytes:config.max_file_bytes,maxPixels:MAX_IMAGE_PIXELS};}
 async function list(token,params,admin=false){
  const owner=await session(db,token,{admin}),page=n(params.get('page'),1,1000000),pageSize=n(params.get('pageSize'),admin?50:100,100),q=text(params.get('search')),p=params.get('purpose')||'all',who=admin?text(params.get('owner'),120):owner.id;
  if(p!=='all')purpose(p);
  const where="a.status<>'deleted' AND (?='' OR a.owner_id=?) AND (?='all' OR a.purpose=?) AND (?='' OR instr(lower(a.name),lower(?))>0 OR (?=1 AND instr(lower(m.username),lower(?))>0))",args=[who,who,p,p,q,q,+admin,q];
  const results=await guardedBatch(db,token,[db.prepare('SELECT count(*) AS total FROM assets a LEFT JOIN members m ON m.id=a.owner_id WHERE '+where).bind(...args),db.prepare('SELECT a.*,m.username FROM assets a LEFT JOIN members m ON m.id=a.owner_id WHERE '+where+' ORDER BY a.created_at DESC,a.id LIMIT ? OFFSET ?').bind(...args,pageSize,(page-1)*pageSize)],{admin});
  const items=[];for(const r of results[1].results){const value=dto(r,await refs(r));const indexed=admin?await db.prepare('SELECT provider FROM stored_objects WHERE storage_key=?').bind(r.remote_path).first():null;items.push(admin?{...value,ownerId:r.owner_id,username:r.username,channel:indexed?.provider||'legacy',channelName:indexed?.provider==='r2'?'R2':'待迁移',remotePath:r.remote_path}:value);}
  return {items,total:results[0].results[0].total,page,pageSize,enabled,...(!admin?{usage:await usage(owner.id)}:{})};
 }
 const settings={
  async get(token){await session(db,token,{admin:true});return {revision:config.revision,enabled,provider:'r2',origin:base,maxFileBytes:config.max_file_bytes,maxPixels:MAX_IMAGE_PIXELS};},
  async save(token,input){
   if(!input||Object.keys(input).some(k=>!['expectedRevision','enabled','maxFileBytes'].includes(k))||!Number.isSafeInteger(input.expectedRevision)||typeof input.enabled!=='boolean'||!Number.isSafeInteger(input.maxFileBytes)||input.maxFileBytes<1||input.maxFileBytes>maxFileBytes)throw fail(400,'上传设置无效');
   const r=(await guardedBatch(db,token,[db.prepare('UPDATE asset_settings SET enabled=?,max_file_bytes=?,revision=revision+1 WHERE singleton=1 AND revision=? RETURNING *').bind(+input.enabled,input.maxFileBytes,input.expectedRevision)],{admin:true}))[0].results[0];if(!r)throw fail(409,'配置版本已变化');Object.assign(config,r);enabled=!!config.enabled;return settings.get(token);
  }
 };
 const assets={maxFileBytes,list:(t,p)=>list(t,p),adminList:(t,p)=>list(t,p,true),
  async upload(token,{bytes,name,purpose:p}){
   const actor=await session(db,token);if(!enabled)throw fail(503,'素材上传已停用');purpose(p);name=text(name,255).replace(/[\/\\]/g,'').trim();if(!name||!bytes?.length)throw fail(400,'图片为空');if(bytes.length>config.max_file_bytes)throw fail(413,'图片过大');
   const image=await thumbnail(bytes),id=randomUUID(),ext={png:'png',jpeg:'jpg',webp:'webp',gif:'gif'}[image.format],original='file/'+id+'.'+ext,thumb='file/'+id+'-thumb.webp',url=base+'/'+original,thumbUrl=base+'/'+thumb,now=Date.now();
   try{await guardedBatch(db,token,[db.prepare("INSERT INTO asset_uploads(id,owner_id,reserved_bytes,original_name,thumb_name,original_path,thumb_path,purpose,status,created_at) VALUES(?,?,?,?,?,?,?,?,'uploading',?)").bind(id,actor.id,bytes.length+image.thumb.length,name,id+'-thumb.webp',original,thumb,p,now)]);}catch(e){throw fileError(e);}
   try{
    await scope(actor.id,p,name).put(original,bytes,{httpMetadata:{contentType:'image/'+(image.format==='jpeg'?'jpeg':image.format),cacheControl:'private,no-store'}});
    await scope(actor.id,p,id+'-thumb.webp').put(thumb,image.thumb,{httpMetadata:{contentType:'image/webp',cacheControl:'private,no-store'}});
    const result=await guardedBatch(db,token,[db.prepare("INSERT INTO file_guards(valid) SELECT 0 WHERE NOT EXISTS(SELECT 1 FROM asset_uploads WHERE id=? AND owner_id=? AND status='uploading')").bind(id,actor.id),db.prepare("INSERT INTO assets(id,owner_id,name,purpose,width,height,size,thumb_size,remote_path,thumb_path,url,thumb_url,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING *").bind(id,actor.id,name,p,image.width,image.height,bytes.length,image.thumb.length,original,thumb,url,thumbUrl,now),db.prepare('DELETE FROM asset_uploads WHERE id=?').bind(id)]);
    return {item:dto(result[1].results[0])};
   }catch(error){
    const committed=await db.prepare('SELECT id FROM assets WHERE id=?').bind(id).first().catch(()=>undefined);
    if(committed===null){await db.prepare("UPDATE asset_uploads SET status='cleanup' WHERE id=?").bind(id).run();try{await scope(actor.id,p).purge(original);await scope(actor.id,p).purge(thumb);await db.prepare('DELETE FROM asset_uploads WHERE id=?').bind(id).run();}catch{/* Retain the durable cleanup journal. */}}
    throw fileError(error);
   }
  },
  async favorite(token,id,value){validId(id);if(typeof value!=='boolean')throw fail(400);const actor=await session(db,token);const r=(await guardedBatch(db,token,[db.prepare("UPDATE assets SET favorite=? WHERE id=? AND owner_id=? AND status='ready' RETURNING *").bind(+value,id,actor.id)]))[0].results[0];if(!r)throw fail(404,'素材不存在');return {item:dto(r,await refs(r))};},
  async remove(token,id,admin=false){
   validId(id);const actor=await session(db,token,{admin}),row=(await guardedBatch(db,token,[db.prepare("SELECT * FROM assets WHERE id=? AND status<>'deleted' AND (?=1 OR owner_id=?)").bind(id,+admin,actor.id)],{admin}))[0].results[0];if(!row)throw fail(404,'素材不存在');
   const records=(await db.prepare('SELECT storage_key FROM stored_objects WHERE owner_id=? AND storage_key IN (?,?)').bind(row.owner_id,row.remote_path,row.thumb_path).all()).results;if(records.length!==2)throw fail(409,'素材文件未迁移，无法移除');
   const r=(await guardedBatch(db,token,[db.prepare("UPDATE assets SET status='deleting' WHERE id=? AND status IN ('ready','delete_failed') AND "+noReferences+' RETURNING id').bind(id,...bindings(row))],{admin}))[0];if(!r.results.length)throw fail(409,'素材仍被引用或正在删除');
   try{const store=scope(row.owner_id,row.purpose);await store.delete([row.remote_path,row.thumb_path]);await db.prepare("UPDATE assets SET status='deleted' WHERE id=? AND status='deleting'").bind(id).run();return {id,remoteDeleted:false};}
   catch{await db.prepare("UPDATE assets SET status='delete_failed' WHERE id=? AND status='deleting'").bind(id).run();throw fail(502,'素材移除未完成，可重试');}
  },
  async remoteList(token,params){
   await session(db,token,{admin:true});const start=Number(params.get('start')||0),count=n(params.get('count'),50,100),q=text(params.get('search'));if(!Number.isSafeInteger(start)||start<0)throw fail(400);
   let cursor,objects=[];do{const result=await bucket.list({prefix:'system/',limit:1000,...(cursor?{cursor}:{})});objects.push(...result.objects);if(objects.length>10000)throw fail(413,'远端文件过多，请使用素材目录查询');cursor=result.truncated?result.cursor:undefined;}while(cursor);
   objects=objects.filter(o=>o.key.toLowerCase().includes(q.toLowerCase())).sort((a,b)=>a.key.localeCompare(b.key));const items=[];
   for(const o of objects.slice(start,start+count)){const indexed=await db.prepare("SELECT id,storage_key,owner_id,owner_name,name FROM stored_objects WHERE provider='r2' AND json_extract(manifest,'$.key')=?").bind(o.key).first();const match=indexed?await db.prepare('SELECT id FROM assets WHERE remote_path=? OR thumb_path=?').bind(indexed.storage_key,indexed.storage_key).first():null;items.push({name:indexed?.name||o.key,remotePath:o.key,url:indexed?base+'/dtab/admin/files/'+indexed.id+'/content':'',size:o.size,uploadedAt:o.uploaded?.toISOString(),channel:'r2',channelName:'R2',...(indexed?{ownerId:indexed.owner_id,username:indexed.owner_name}:{}),...(match?{assetId:match.id}:{})});}
   return {items,total:objects.length,start,count,enabled:!!bucket};
  },
  async uploads(token,params){const page=n(params.get('page'),1,1000000),pageSize=n(params.get('pageSize'),50,100);const r=await guardedBatch(db,token,[db.prepare('SELECT u.*,m.username FROM asset_uploads u JOIN members m ON m.id=u.owner_id ORDER BY created_at LIMIT ? OFFSET ?').bind(pageSize,(page-1)*pageSize),db.prepare('SELECT count(*) AS total FROM asset_uploads')],{admin:true});return {items:r[0].results.map(u=>({id:u.id,ownerId:u.owner_id,username:u.username,reservedBytes:u.reserved_bytes,originalName:u.original_name,thumbName:u.thumb_name,originalPath:u.original_path,thumbPath:u.thumb_path,status:u.status,createdAt:new Date(u.created_at).toISOString(),cleanable:u.created_at<Date.now()-300000})),total:r[1].results[0].total,page,pageSize,enabled:!!bucket};},
  async cleanup(token,id){validId(id);const r=(await guardedBatch(db,token,[db.prepare("UPDATE asset_uploads SET status='cleanup' WHERE id=? AND created_at<? AND NOT EXISTS(SELECT 1 FROM assets WHERE assets.id=asset_uploads.id) RETURNING *").bind(id,Date.now()-300000)],{admin:true}))[0].results[0];if(!r)throw fail(409,'上传尚在进行或已经完成');for(const key of [r.original_path,r.thumb_path]){const object=await db.prepare('SELECT owner_id,purpose FROM stored_objects WHERE storage_key=?').bind(key).first();if(object){if(object.owner_id!==r.owner_id)throw fail(409,'上传文件归属不一致');await scope(object.owner_id,object.purpose).purge(key);}}await db.prepare('DELETE FROM asset_uploads WHERE id=?').bind(id).run();return {cleaned:true,unresolved:[]};}
 };
 async function serve(request){
  const key=new URL(request.url).pathname.slice(1);if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405});
  const actor=await session(db,readCookie(request.headers,'ddli_web_token'));
  const row=await db.prepare("SELECT owner_id,purpose FROM assets WHERE status='ready' AND (remote_path=? OR thumb_path=?)").bind(key,key).first();if(!row||(!actor.administrator&&row.owner_id!==actor.id))return new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
  const store=scope(row.owner_id,row.purpose),object=request.method==='HEAD'?await store.head(key):await store.get(key);if(!object)return new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
  const headers=new Headers();object.writeHttpMetadata(headers);headers.set('Cache-Control','private,no-store');headers.set('ETag',object.httpEtag);headers.set('X-Content-Type-Options','nosniff');headers.set('Content-Length',String(object.size));
  return new Response(request.method==='HEAD'?null:object.body,{status:200,headers});
 }
 return {assets,settings,serve};
}
