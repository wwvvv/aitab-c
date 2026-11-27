import {randomBytes} from 'node:crypto';
import {parseWallpaper,parseWallpaperQuery,wallpaperCategories} from './wallpaper-contract.mjs';
const latest='first_published_at DESC NULLS LAST,latest_rank ASC NULLS LAST,id';
const publicRow=r=>({_id:r.id,raw:r.raw,thumb:r.thumb||r.raw,...(r.name?{name:r.name}:{})});
export function createWallpapers({pool}){
 return {
  categories:()=>({code:200,data:wallpaperCategories}),
  async listPublic(params=new URLSearchParams()){
   const {category,page,size,sortKey,seed}=parseWallpaperQuery(params);
   const values=[category],where="published AND ($1='' OR $1=ANY(categories))";
   const count=Number((await pool.query('SELECT count(*) AS count FROM aitab_lite.public_wallpapers WHERE '+where,values)).rows[0].count);
   let order=sortKey==='useTotal'?'hot_rank ASC NULLS LAST,first_published_at ASC NULLS LAST,id':latest;
   // One stable shuffle for every native infinite-scroll page of this batch.
   if(sortKey==='random'){values.push(seed||String(Date.now()));order='md5(id||$2),id';}
   const n=values.length;values.push(size,(page-1)*size);
   const rows=(await pool.query('SELECT id,name,raw,thumb FROM aitab_lite.public_wallpapers WHERE '+where+' ORDER BY '+order+` LIMIT $${n+1} OFFSET $${n+2}`,values)).rows;
   return {code:200,data:rows.map(publicRow),count,page,size,pages:Math.ceil(count/size)};
  },
  async random(){
   const r=(await pool.query('SELECT raw,thumb FROM aitab_lite.public_wallpapers WHERE published ORDER BY random() LIMIT 1')).rows[0];
   return r?{code:200,data:r.raw,thumb:r.thumb||r.raw}:{code:200,data:'',thumb:''};
  },
  async list(db,params){
   const {category,q,status,page:requested,size}=parseWallpaperQuery(params,true),values=[category,q,status];
   const where="($1='' OR $1=ANY(categories)) AND ($2='' OR position(lower($2) in lower(id||' '||name||' '||raw))>0) AND ($3='all' OR published=($3='published'))";
   const total=Number((await db.query('SELECT count(*) AS total FROM aitab_lite.public_wallpapers WHERE '+where,values)).rows[0].total),page=Math.min(requested,Math.max(1,Math.ceil(total/size)));
   const items=(await db.query('SELECT id,name,raw,thumb,categories,published,hot_rank AS "hotRank" FROM aitab_lite.public_wallpapers WHERE '+where+' ORDER BY '+latest+' LIMIT $4 OFFSET $5',[...values,size,(page-1)*size])).rows;
   return {items,total,page,pageSize:size};
  },
  async save(db,id,input){
   const v=parseWallpaper(input);if(id&&!/^[a-f0-9]{24}$/.test(id))throw Object.assign(Error('Invalid wallpaper ID'),{status:400});
   const values=[id||randomBytes(12).toString('hex'),v.name,v.raw,v.thumb,v.categories,v.published];
   const sql=id?'UPDATE aitab_lite.public_wallpapers SET name=$2,raw=$3,thumb=$4,categories=$5,published=$6,first_published_at=CASE WHEN $6 AND latest_rank IS NULL THEN COALESCE(first_published_at,clock_timestamp()) ELSE first_published_at END WHERE id=$1 RETURNING id':'INSERT INTO aitab_lite.public_wallpapers(id,name,raw,thumb,categories,published,first_published_at) VALUES($1,$2,$3,$4,$5,$6,CASE WHEN $6 THEN clock_timestamp() END) RETURNING id';
   const result=await db.query(sql,values);if(!result.rowCount)throw Object.assign(Error('Wallpaper not found'),{status:404});return {id:values[0]};
  },
  async remove(db,id){
   if(typeof id!=='string'||!/^[a-f0-9]{24}$/.test(id))throw Object.assign(Error('Invalid wallpaper ID'),{status:400});
   const result=await db.query('DELETE FROM aitab_lite.public_wallpapers WHERE id=$1 RETURNING id',[id]);
   if(!result.rowCount)throw Object.assign(Error('Wallpaper not found'),{status:404});return {id:result.rows[0].id};
  },
 };
}
