import {createHash} from 'node:crypto';
import {withClient,transaction,setLocal} from '../db/pg.mjs';
import {signRequest} from '../storage/sigv4.mjs';
import {PART_SIZE} from './uploads.mjs';

const reject=(status,message,code)=>Object.assign(new Error(message),{status,code});
const notFound=()=>reject(404,'文件不存在','CREATOR_MEDIA_NOT_FOUND');
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const keyFor=(appId,releaseId,slot,digest)=>`creator-media/${appId}/${releaseId}/${slot}/${digest}.webp`;

export async function stageCreatorMedia(env,{actorId,appId,fileId,slot}){
 if(!actorId)throw reject(401,'未登录','AUTH_REQUIRED');
 if(!['icon','cover'].includes(slot))throw reject(400,'图片用途不正确','CREATOR_MEDIA_SLOT');
 if(!/^[a-z][a-z0-9.-]{2,95}$/.test(appId))throw reject(400,'应用标识不正确','CREATOR_MEDIA_APP');
 const file=await withClient(env,async client=>{
  const {rows}=await client.query(`SELECT f.object_key,f.content_type,f.size,f.sha256 FROM aitab_lite.files f
    JOIN aitab_lite.catalog_apps a ON a.app_id=f.app_id
    WHERE f.id=$1 AND f.owner_id=$2 AND f.app_id=$3 AND f.status='ready' AND f.provider='r2'
      AND a.developer_id=$2`,[fileId,actorId,appId]);
  if(!rows.length)throw notFound();
  return rows[0];
 });
 if(!/^image\/(png|jpeg|webp|gif)$/.test(file.content_type)||Number(file.size)<=0)throw reject(415,'请选择 PNG、JPEG、WebP 或 GIF 图片','CREATOR_MEDIA_TYPE');
 if(Number(file.size)>PART_SIZE)throw reject(413,'图片不能超过 8 MiB','CREATOR_MEDIA_SIZE');
 if(!env.PRIVATE_FILES)throw reject(503,'私有文件存储不可用','PRIVATE_MEDIA_STORAGE');
 const signed=signRequest(env,{method:'GET',key:file.object_key});
 const original=await fetch(signed.url,{method:'GET',headers:signed.headers,redirect:'manual'});
 if(original.status!==200)throw reject(503,'原图片无法读取','CREATOR_MEDIA_STORAGE');
 if(Number(original.headers.get('content-length'))!==Number(file.size))throw reject(409,'私有文件大小与记录不符','CREATOR_MEDIA_SIZE');
 const bytes=Buffer.from(await original.arrayBuffer());
 if(sha256(bytes)!==file.sha256)throw reject(409,'私有文件与登记摘要不符','CREATOR_MEDIA_HASH');
 const {thumbnail}=await import('../images.mjs');
 const image=await thumbnail(bytes),webp=Buffer.from(image.thumb),digest=sha256(webp),stagedKey=`creator-media-staged/${actorId}/${appId}/${slot}/${digest}.webp`;
 const stored=await env.PRIVATE_FILES.put(stagedKey,webp,{httpMetadata:{contentType:'image/webp',cacheControl:'private,no-store'},customMetadata:{sha256:digest},onlyIf:{etagDoesNotMatch:'*'}});
 if(!stored){const existing=await env.PRIVATE_FILES.get(stagedKey);if(!existing||!Buffer.from(await existing.arrayBuffer()).equals(webp))throw reject(409,'图片存储对象冲突','CREATOR_MEDIA_COLLISION');}
 await withClient(env,async client=>transaction(client,async tx=>{
  await setLocal(tx,'actor',actorId);
  const {rows}=await tx.query(`SELECT 1 FROM aitab_lite.catalog_apps WHERE app_id=$1 AND developer_id=$2 FOR UPDATE`,[appId,actorId]);
  if(!rows.length)throw notFound();
  await tx.query(`INSERT INTO aitab_lite.creator_app_media(app_id,slot,owner_id,source_file_id,staged_key,content_hash,updated_at)
    VALUES($1,$2,$3,$4,$5,$6,now()) ON CONFLICT(app_id,slot) DO UPDATE SET owner_id=EXCLUDED.owner_id,
    source_file_id=EXCLUDED.source_file_id,staged_key=EXCLUDED.staged_key,content_hash=EXCLUDED.content_hash,updated_at=now()`,
    [appId,slot,actorId,fileId,stagedKey,digest]);
 }));
 return {appId,slot,contentHash:digest,width:image.width,height:image.height};
}

export async function snapshotCreatorMedia(tx,{appId,releaseId}){
 const {rows}=await tx.query(`SELECT slot,staged_key,content_hash FROM aitab_lite.creator_app_media WHERE app_id=$1`,[appId]);
 for(const row of rows){
  const releaseKey=keyFor(appId,releaseId,row.slot,row.content_hash);
  await tx.query(`INSERT INTO aitab_lite.creator_release_media(release_id,app_id,slot,staged_key,content_hash,release_key)
   VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(release_id,slot) DO NOTHING`,
   [releaseId,appId,row.slot,row.staged_key,row.content_hash,releaseKey]);
 }
 return rows.length;
}
export async function pointCatalogMediaToRelease(tx,{appId,releaseId}){
 await tx.query(`UPDATE aitab_lite.catalog_apps a
  SET icon_url=COALESCE((SELECT '/creator/media/' || a.app_id || '/' || m.release_id || '/icon/' || m.content_hash || '.webp'
                  FROM aitab_lite.creator_release_media m
                 WHERE m.app_id=a.app_id AND m.release_id=$2 AND m.slot='icon'),''),
      cover_url=COALESCE((SELECT '/creator/media/' || a.app_id || '/' || m.release_id || '/cover/' || m.content_hash || '.webp'
                   FROM aitab_lite.creator_release_media m
                  WHERE m.app_id=a.app_id AND m.release_id=$2 AND m.slot='cover'),''),
      updated_at=now()
  WHERE a.app_id=$1`,[appId,releaseId]);
}

export async function prepareCreatorReleaseMedia(env,{releaseId},withClientImpl=withClient){
 const {rows}=await withClientImpl(env,client=>client.query(`SELECT staged_key,release_key,content_hash FROM aitab_lite.creator_release_media WHERE release_id=$1`,[releaseId]));
 if(!rows.length)return;
 if(!env.PRIVATE_FILES)throw reject(503,'私有图片存储不可用','PRIVATE_MEDIA_STORAGE');
 for(const row of rows){
  const source=await env.PRIVATE_FILES.get(row.staged_key);
  if(!source)throw reject(409,'候选图片资源缺失','CREATOR_MEDIA_MISSING');
  const bytes=Buffer.from(await source.arrayBuffer());
  if(sha256(bytes)!==row.content_hash)throw reject(409,'候选图片摘要不匹配','CREATOR_MEDIA_HASH');
  const stored=await env.PRIVATE_FILES.put(row.release_key,bytes,{httpMetadata:{contentType:'image/webp',cacheControl:'private,no-store'},customMetadata:{sha256:row.content_hash},onlyIf:{etagDoesNotMatch:'*'}});
  if(!stored){const existing=await env.PRIVATE_FILES.get(row.release_key);if(!existing||!Buffer.from(await existing.arrayBuffer()).equals(bytes))throw reject(409,'候选图片对象冲突','CREATOR_MEDIA_COLLISION');}
 }
}

export async function serveCreatorMedia(env,{appId,releaseId,slot,digest},withClientImpl=withClient){
 if(!['icon','cover'].includes(slot)||!/^[a-f0-9]{64}$/.test(digest))return new Response('Not found',{status:404,headers:{'Cache-Control':'no-store'}});
 const {rows}=await withClientImpl(env,client=>client.query(`SELECT m.release_key FROM aitab_lite.creator_release_media m
  JOIN aitab_lite.app_release_pointer p ON p.release_id=m.release_id AND p.app_id=m.app_id AND p.channel='stable'
  JOIN aitab_lite.catalog_releases r ON r.release_id=p.release_id AND r.status='published'
  JOIN aitab_lite.catalog_apps a ON a.app_id=m.app_id AND a.status='published' AND a.visibility='public'
  LEFT JOIN aitab_lite.app_publication_state s ON s.app_id=a.app_id
  WHERE m.app_id=$1 AND m.release_id=$2 AND m.slot=$3 AND m.content_hash=$4 AND COALESCE(s.suspended,false)=false LIMIT 1`,
  [appId,releaseId,slot,digest]));
 if(!rows.length||!env.PRIVATE_FILES)return new Response('Not found',{status:404,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 const object=await env.PRIVATE_FILES.get(rows[0].release_key);
 if(!object)return new Response('Not found',{status:404,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 return new Response(object.body,{headers:{'Content-Type':'image/webp','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'cross-origin','Vary':'Cookie'}});
}

