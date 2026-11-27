import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {createSessionTransaction} from './documents.mjs';

const fail=(status,message)=>Object.assign(Error(message),{status});
const purposes=new Set(['wallpaper','icon','component']);
const defaults={limitBytes:1073741824,maxFileBytes:10485760};
const number=(value,fallback,max)=>{if(value===null||value===undefined||value==='')return fallback;if(!/^[1-9]\d*$/.test(String(value))||!Number.isSafeInteger(Number(value))||Number(value)>max)throw fail(400,'分页参数无效');return Number(value);};
const text=(value,max=200)=>{if(value===null||value===undefined)return '';if(typeof value!=='string'||value.length>max||value.includes('\0'))throw fail(400,'查询参数无效');return value;};
const purpose=value=>{value=value||'all';if(value!=='all'&&!purposes.has(value))throw fail(400,'素材用途无效');return value;};
const uuid=value=>{if(typeof value!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value))throw fail(400,'素材编号无效');return value;};
const item=(row,refs=[])=>({id:row.id,name:row.name,purpose:row.purpose,width:row.width,height:row.height,size:Number(row.size),url:row.url,thumbUrl:row.thumb_url,createdAt:row.created_at instanceof Date?row.created_at.toISOString():row.created_at,favorite:row.favorite,inUse:refs.length>0,references:refs,status:row.status});
async function references(db,row){
 const result=await db.query(`SELECT
 EXISTS(SELECT 1 FROM aitab_lite.documents t WHERE strpos(to_jsonb(t)::text,$1)>0 OR strpos(to_jsonb(t)::text,$2)>0) AS documents,
 EXISTS(SELECT 1 FROM aitab_lite.notes_v2 t WHERE strpos(to_jsonb(t)::text,$1)>0 OR strpos(to_jsonb(t)::text,$2)>0) AS notes,
 EXISTS(SELECT 1 FROM aitab_lite.notes_state t WHERE strpos(to_jsonb(t)::text,$1)>0 OR strpos(to_jsonb(t)::text,$2)>0) AS legacy_snapshot,
 EXISTS(SELECT 1 FROM aitab_lite.history_snapshots t WHERE strpos(to_jsonb(t)::text,$1)>0 OR strpos(to_jsonb(t)::text,$2)>0) AS history,
 EXISTS(SELECT 1 FROM aitab_lite.site_settings t WHERE strpos(to_jsonb(t)::text,$1)>0 OR strpos(to_jsonb(t)::text,$2)>0) AS settings,
 EXISTS(SELECT 1 FROM aitab_lite.public_wallpapers t WHERE strpos(to_jsonb(t)::text,$1)>0 OR strpos(to_jsonb(t)::text,$2)>0) AS wallpapers,
 EXISTS(SELECT 1 FROM aitab_lite.public_websites t WHERE strpos(to_jsonb(t)::text,$1)>0 OR strpos(to_jsonb(t)::text,$2)>0) AS websites,
 EXISTS(SELECT 1 FROM aitab_lite.public_widgets t WHERE strpos(to_jsonb(t)::text,$1)>0 OR strpos(to_jsonb(t)::text,$2)>0) AS widgets,
 EXISTS(SELECT 1 FROM aitab_lite.app_center_apps t WHERE strpos(to_jsonb(t)::text,$1)>0 OR strpos(to_jsonb(t)::text,$2)>0) AS apps`,[row.url,row.thumb_url]);
 const usage=result.rows[0],labels=[];
 if(usage.documents)labels.push('桌面');
 if(usage.notes||usage.legacy_snapshot)labels.push('便签');
 if(usage.history)labels.push('历史记录');
 if(usage.settings)labels.push('默认桌面或站点设置');
 if(usage.wallpapers)labels.push('公共壁纸');
 if(usage.websites)labels.push('公共网站');
 if(usage.widgets)labels.push('公共组件');
 if(usage.apps)labels.push('应用目录');
 return labels;
}
export function createAssets({pool,imgbed=null,limits=null}){
 const transaction=createSessionTransaction(pool),config={...defaults,...(limits||{})},enabled=Boolean(imgbed);
 const authorize=async(db,owner)=>{if((await db.query('SELECT aitab_lite.lock_asset_administrator($1) AS allowed',[owner])).rows[0]?.allowed!==true)throw fail(403,'需要管理员权限');};
 const adminTransaction=(token,operation)=>transaction(token,async(db,owner)=>{await authorize(db,owner);return operation(db,owner);});
 const withLock=async(id,operation)=>{
  const db=await pool.connect();
  try{
   await db.query('BEGIN');
   // Transaction-scoped lock: released by COMMIT or ROLLBACK, so a crashed
   // request cannot leave a session lock behind and block the next one.
   const locked=(await db.query('SELECT pg_try_advisory_xact_lock(hashtextextended($1, 1145326671)) AS locked',[id])).rows[0].locked;
   if(!locked){await db.query('ROLLBACK');throw fail(409,'素材操作进行中');}
   const transact=createSessionTransaction({connect:async()=>({query:db.query.bind(db),release(){},inTransaction:true})});
   const result=await operation(db,transact);
   await db.query('COMMIT');
   return result;
  }catch(error){
   await db.query('ROLLBACK').catch(()=>{});
   throw error;
  }finally{db.release();}
 };
 const usage=async(db,owner)=>{const row=(await db.query(`SELECT COALESCE((SELECT sum(size+thumb_size) FROM aitab_lite.assets WHERE owner_id=$1 AND status<>'deleted'),0)+COALESCE((SELECT sum(reserved_bytes) FROM aitab_lite.asset_uploads WHERE owner_id=$1),0) AS bytes,(SELECT count(*) FROM aitab_lite.assets WHERE owner_id=$1 AND status<>'deleted') AS files`,[owner])).rows[0];return {bytes:Number(row.bytes),files:Number(row.files),limitBytes:config.limitBytes,maxFileBytes:config.maxFileBytes};};
 const list=async(db,owner,params,admin=false)=>{
  const page=number(params.get('page'),1,1000000),pageSize=number(params.get('pageSize'),admin?50:100,100),search=text(params.get('search')),p=purpose(params.get('purpose')),filterOwner=admin?text(params.get('owner'),120):owner;
  if(!enabled){
   const tables=(await db.query("SELECT to_regclass('aitab_lite.assets') AS assets,to_regclass('aitab_lite.asset_uploads') AS uploads")).rows[0];
   if(!tables.assets&&!tables.uploads)return {items:[],total:0,page,pageSize,...(!admin?{usage:{bytes:0,files:0,limitBytes:config.limitBytes,maxFileBytes:config.maxFileBytes}}:{}),enabled:false};
  }
  const args=[filterOwner||'',p,search];
  const where=`a.status<>'deleted' AND ($1='' OR a.owner_id=$1) AND ($2='all' OR a.purpose=$2) AND ($3='' OR strpos(lower(a.name),lower($3))>0${admin?' OR strpos(lower(m.username),lower($3))>0':''})`;
  const total=Number((await db.query(`SELECT count(*) FROM aitab_lite.assets a LEFT JOIN aitab_lite.members m ON m.id=a.owner_id WHERE ${where}`,args)).rows[0].count);
  const rows=(await db.query(`SELECT a.*,m.username FROM aitab_lite.assets a LEFT JOIN aitab_lite.members m ON m.id=a.owner_id WHERE ${where} ORDER BY a.created_at DESC,a.id LIMIT $4 OFFSET $5`,[...args,pageSize,(page-1)*pageSize])).rows;
  const items=[];for(const row of rows){const base=item(row,await references(db,row));items.push(admin?{...base,ownerId:row.owner_id,username:row.username,channel:row.channel,channelName:row.channel_name,remotePath:row.remote_path}:base);}
  return {items,total,page,pageSize,...(!admin?{usage:await usage(db,owner)}:{}),enabled};
 };
 return Object.freeze({
  maxFileBytes:config.maxFileBytes,
  list:(token,params)=>transaction(token,(db,owner)=>list(db,owner,params)),
  adminList:(token,params)=>adminTransaction(token,db=>list(db,null,params,true)),
  async upload(token,{bytes,name,purpose:p}){
   await transaction(token,()=>true);
   if(!enabled)throw fail(503,'图片服务未启用');
   if(!purposes.has(p))throw fail(400,'素材用途无效');
   if(!Buffer.isBuffer(bytes)||!bytes.length)throw fail(400,'图片为空');
   if(bytes.length>config.maxFileBytes)throw fail(413,'图片过大');
   name=text(name,255).replace(/[\x00-\x1f\x7f/\\]/g,'').trim();if(!name)throw fail(400,'文件名无效');
   let metadata,thumb;try{const image=sharp(bytes,{limitInputPixels:40000000,animated:false,failOn:'error'});metadata=await image.metadata();if(!['png','jpeg','webp','gif'].includes(metadata.format)||!metadata.width||!metadata.height||metadata.width*metadata.height>40000000)throw Error('invalid');thumb=await image.rotate().resize({width:512,height:512,fit:'inside',withoutEnlargement:true}).webp().toBuffer();}catch{throw fail(415,'仅支持有效的 PNG、JPEG、WebP 或 GIF 图片');}
   const id=randomUUID(),ext={png:'png',jpeg:'jpg',webp:'webp',gif:'gif'}[metadata.format],originalName=randomUUID()+'.'+ext,thumbName=randomUUID()+'.webp',reserved=bytes.length+thumb.length;
   await transaction(token,async(db,owner)=>{
    if(config.managed){
     await db.query('SELECT pg_advisory_xact_lock(1145326672)');
     const active=(await db.query("SELECT config->>'origin' AS origin FROM aitab_lite.asset_settings WHERE singleton FOR SHARE")).rows[0];
     if(active?.origin!==config.origin)throw fail(409,'存储配置已变化，请重新上传');
    }
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 1145326670))',[owner]);
    const current=await usage(db,owner);if(current.bytes+reserved>config.limitBytes)throw fail(409,'素材空间不足');
    await db.query(`INSERT INTO aitab_lite.asset_uploads(id,owner_id,reserved_bytes,original_name,thumb_name,status) VALUES($1,$2,$3,$4,$5,'uploading')`,[id,owner,reserved,originalName,thumbName]);
   });
   return withLock(id,async(db,transact)=>{
   await transact(token,async(client,owner)=>{if(!(await client.query('SELECT 1 FROM aitab_lite.asset_uploads WHERE id=$1 AND owner_id=$2',[id,owner])).rowCount)throw fail(409,'上传记录不存在');});
   let original=null,thumbnail=null,uncertain=false;
   try{
    uncertain=true;original=await imgbed.upload(bytes,originalName,p);uncertain=false;
    await db.query('UPDATE aitab_lite.asset_uploads SET original_path=$2 WHERE id=$1',[id,original.remotePath]);
    uncertain=true;thumbnail=await imgbed.upload(thumb,thumbName,p);uncertain=false;
    await db.query('UPDATE aitab_lite.asset_uploads SET thumb_path=$2 WHERE id=$1',[id,thumbnail.remotePath]);
    return await transact(token,async(db,owner)=>{const journal=(await db.query('SELECT id FROM aitab_lite.asset_uploads WHERE id=$1 AND owner_id=$2 FOR UPDATE',[id,owner])).rowCount;if(!journal)throw fail(409,'上传记录不存在');const row=(await db.query(`INSERT INTO aitab_lite.assets(id,owner_id,name,purpose,width,height,size,thumb_size,remote_path,thumb_path,url,thumb_url,channel,channel_name) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,[id,owner,name,p,metadata.width,metadata.height,bytes.length,thumb.length,original.remotePath,thumbnail.remotePath,original.url,thumbnail.url,config.channel||'',config.channels?.[p]||''])).rows[0];await db.query('DELETE FROM aitab_lite.asset_uploads WHERE id=$1',[id]);return {item:item(row)};});
   }catch(error){
    // A failed COMMIT may already have published the asset. Never remove
    // remote objects until the catalogue conclusively says it is absent.
    let absent=false;
    try{absent=!(await db.query('SELECT 1 FROM aitab_lite.assets WHERE id=$1',[id])).rowCount;}catch{}
    if(absent){
     await db.query("UPDATE aitab_lite.asset_uploads SET status='cleanup',original_path=COALESCE($2,original_path),thumb_path=COALESCE($3,thumb_path) WHERE id=$1",[id,original?.remotePath||null,thumbnail?.remotePath||null]).catch(()=>{});
     let cleaned=!uncertain;
     for(const remote of [original,thumbnail])if(remote){try{await imgbed.remove(remote.remotePath);}catch{cleaned=false;}}
     if(cleaned)await db.query('DELETE FROM aitab_lite.asset_uploads WHERE id=$1',[id]).catch(()=>{});
    }
    throw error;
   }
   });
  },
  favorite:(token,id,value)=>transaction(token,async(db,owner)=>{uuid(id);if(typeof value!=='boolean')throw fail(400,'收藏参数无效');const row=(await db.query("UPDATE aitab_lite.assets SET favorite=$3 WHERE id=$1 AND owner_id=$2 AND status='ready' RETURNING *",[id,owner,value])).rows[0];if(!row)throw fail(404,'素材不存在');return {item:item(row,await references(db,row))};}),
  async remove(token,id,admin=false){
   uuid(id);if(!enabled)throw fail(503,'图片服务未启用');
   return withLock(id,async(lock,transact)=>{
    const row=await transact(token,async(db,owner)=>{
     if(admin)await authorize(db,owner);
     await db.query('SELECT pg_advisory_xact_lock(1145326667)');
     const asset=(await db.query("SELECT * FROM aitab_lite.assets WHERE id=$1 AND ($2 OR owner_id=$3) AND status<>'deleted' FOR UPDATE",[id,admin,owner])).rows[0];
     if(!asset)throw fail(404,'素材不存在');
     if(config.managed&&new URL(asset.url).origin!==config.origin)throw fail(409,'素材所属图床与当前配置不一致');
     if((await references(db,asset)).length)throw fail(409,'素材正在使用，无法删除');
     await db.query("UPDATE aitab_lite.assets SET status='deleting' WHERE id=$1",[id]);return asset;
    });
    try{
     await imgbed.remove(row.remote_path);await imgbed.remove(row.thumb_path);
     await lock.query("UPDATE aitab_lite.assets SET status='deleted' WHERE id=$1",[id]);
    }catch(error){await lock.query("UPDATE aitab_lite.assets SET status='delete_failed' WHERE id=$1",[id]).catch(()=>{});throw error;}
    if(admin)await transact(token,(db,owner)=>authorize(db,owner));
    const verified=['cfr2','s3'].includes(row.channel);
    return {removed:true,remoteDeleted:verified,remoteStatus:verified?'deleted':'unverified'};
   });
  },
  async remoteList(token,params){
   await adminTransaction(token,()=>true);
   const start=number(params.get('start')==='0'?null:params.get('start'),0,1000000),count=number(params.get('count'),50,100),search=text(params.get('search'));
   const result=enabled?await imgbed.list({start,count,search}):{items:[],total:0};
   return adminTransaction(token,async db=>{
    const paths=result.items.map(x=>x.remotePath);
    const rows=paths.length?(await db.query('SELECT id,owner_id,remote_path,thumb_path FROM aitab_lite.assets WHERE remote_path=ANY($1::text[]) OR thumb_path=ANY($1::text[])',[paths])).rows:[];
    const mapped=new Map();for(const row of rows){mapped.set(row.remote_path,row);mapped.set(row.thumb_path,row);}
    return {items:result.items.map(x=>{const row=mapped.get(x.remotePath);return {remotePath:x.remotePath,name:x.name,url:x.url,size:x.size,channel:x.channel,channelName:x.channelName,createdAt:x.createdAt,...(row?{ownerId:row.owner_id,assetId:row.id}:{})};}),total:result.total,start,count,enabled};
   });
  },
  uploads:(token,params)=>adminTransaction(token,async db=>{
   const page=number(params.get('page'),1,1000000),pageSize=number(params.get('pageSize'),50,100);
   if(!enabled){const tables=(await db.query("SELECT to_regclass('aitab_lite.asset_uploads') AS uploads")).rows[0];if(!tables.uploads)return {items:[],total:0,page,pageSize,enabled:false};}
   const total=Number((await db.query('SELECT count(*) FROM aitab_lite.asset_uploads')).rows[0].count);
   const rows=(await db.query('SELECT u.*,m.username FROM aitab_lite.asset_uploads u LEFT JOIN aitab_lite.members m ON m.id=u.owner_id ORDER BY u.created_at DESC,u.id LIMIT $1 OFFSET $2',[pageSize,(page-1)*pageSize])).rows;
   return {items:rows.map(r=>({id:r.id,ownerId:r.owner_id,username:r.username,originalName:r.original_name,thumbName:r.thumb_name,originalPath:r.original_path,thumbPath:r.thumb_path,reservedBytes:Number(r.reserved_bytes),status:r.status,createdAt:r.created_at instanceof Date?r.created_at.toISOString():r.created_at})),total,page,pageSize,enabled};
  }),
  async cleanup(token,id,confirmMissing=false){
   uuid(id);if(typeof confirmMissing!=='boolean')throw fail(400,'确认参数无效');
   return withLock(id,async(db,transact)=>{
    const row=await transact(token,async(client,owner)=>{
     await authorize(client,owner);
     const journal=(await client.query("SELECT *,created_at<clock_timestamp()-interval '5 minutes' AS old FROM aitab_lite.asset_uploads WHERE id=$1 FOR UPDATE",[id])).rows[0];
     if(!journal)throw fail(404,'上传记录不存在');
     if(!journal.old)throw fail(409,'上传记录尚未过期');
     if((await client.query('SELECT 1 FROM aitab_lite.assets WHERE id=$1',[id])).rowCount){await client.query('DELETE FROM aitab_lite.asset_uploads WHERE id=$1',[id]);return null;}
     return journal;
    });
    if(!row)return {cleaned:true,unresolved:[]};
    if(!enabled)throw fail(503,'图片服务未启用');
    const unresolved=[];
    for(const [name,known] of [[row.original_name,row.original_path],[row.thumb_name,row.thumb_path]]){
     let paths=known?[known]:[],complete=true;
     if(!known){
      try{for(let start=0;;start+=100){const result=await imgbed.list({start,count:100,search:name});paths.push(...result.items.filter(x=>x.remotePath.split('/').at(-1)===name).map(x=>x.remotePath));if(start+result.items.length>=result.total)break;if(!result.items.length||start>=9900){complete=false;break;}}}catch{complete=false;}
      if(!complete||(!paths.length&&!confirmMissing)){unresolved.push(name);continue;}
     }
     for(const path of new Set(paths)){
      try{
       if((await db.query('SELECT 1 FROM aitab_lite.assets WHERE remote_path=$1 OR thumb_path=$1',[path])).rowCount){unresolved.push(name);continue;}
       await imgbed.remove(path);
      }catch{unresolved.push(name);}
     }
    }
    await transact(token,async(client,owner)=>{await authorize(client,owner);if(!unresolved.length)await client.query('DELETE FROM aitab_lite.asset_uploads WHERE id=$1',[id]);else await client.query("UPDATE aitab_lite.asset_uploads SET status='cleanup' WHERE id=$1",[id]);});
    return {cleaned:unresolved.length===0,unresolved:[...new Set(unresolved)]};
   });
  }
 });
}
