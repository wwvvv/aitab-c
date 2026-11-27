import {parseWidget,parseWidgetQuery} from './widget-contract.mjs';
import {retiredComponents} from './retired-components.mjs';
import {hasExternalIframe,localIframeSql} from './external-iframe-components.mjs';
import {appCoverUrl} from './app-cover-art.mjs';
import {nativeIconUrl} from './app-icons.mjs';
const unavailableComponents=retiredComponents;
const retired=new Set(retiredComponents);
const fields='id,name,description,icon,categories,sort_order AS "sortOrder",published,recommended,review_note AS "reviewNote",requires_login AS "requiresLogin",tier,original->>\'component\' AS component';
export const widgetDescription=(component,description)=>component==='bookmarks'&&description==='itab书签管理，更高效的管理您的书签，方便您的使用'?'使用浏览器自带的书签管理功能':description;
export const widgetCover=original=>typeof original?.cover_image==='string'&&original.cover_image.trim()?original.cover_image:appCoverUrl(original?.component);
const publicRow=r=>({...r.original,_id:r.id,name:r.name,description:widgetDescription(r.original?.component,r.description),src:nativeIconUrl(r.original?.component,r.icon),cover_image:widgetCover(r.original),categorys:r.categories,requiresLogin:r.requires_login,tier:r.tier});
export function createWidgets({pool}){
 return {
  async listPublic(params=new URLSearchParams()){
   const {category,q,page,size,sortKey}=parseWidgetQuery(params),values=[category,q,unavailableComponents];
   const where="published AND "+localIframeSql+" AND (original->>'component' IS NULL OR NOT (original->>'component'=ANY($3::text[]))) AND ($1='' OR $1=ANY(categories)) AND ($2='' OR position(lower($2) in lower(name||' '||description))>0)";
   const count=Number((await pool.query('SELECT count(*) AS count FROM aitab_lite.public_widgets WHERE '+where,values)).rows[0].count);
   // Popularity remains the original snapshot, never a fabricated local counter.
   const order=sortKey==='downloadCount'?"COALESCE((original->>'downloadCount')::bigint,0) DESC,sort_order,id":'sort_order,id';
   const rows=(await pool.query('SELECT * FROM aitab_lite.public_widgets WHERE '+where+' ORDER BY '+order+' LIMIT $4 OFFSET $5',[...values,size,(page-1)*size])).rows;
   return {code:200,data:rows.map(publicRow),count,page,size,pages:Math.ceil(count/size)};
  },
  async random(){const rows=(await pool.query("SELECT * FROM aitab_lite.public_widgets WHERE published AND "+localIframeSql+" AND recommended AND (original->>'component' IS NULL OR NOT (original->>'component'=ANY($1::text[]))) ORDER BY random() LIMIT 6",[unavailableComponents])).rows;return {code:200,data:rows.map(publicRow)};},
  async list(db,params){
   const {category,q,status,recommended,page:requested,size}=parseWidgetQuery(params,true),values=[category,q,status,recommended];
   const where="($1='' OR $1=ANY(categories)) AND ($2='' OR position(lower($2) in lower(name||' '||description||' '||(original->>'component')))>0) AND ($3='all' OR published=($3='published')) AND ($4='all' OR recommended=($4='yes'))";
   const total=Number((await db.query('SELECT count(*) AS total FROM aitab_lite.public_widgets WHERE '+where,values)).rows[0].total),page=Math.min(requested,Math.max(1,Math.ceil(total/size)));
   const items=(await db.query('SELECT '+fields+' FROM aitab_lite.public_widgets WHERE '+where+' ORDER BY sort_order,id LIMIT $5 OFFSET $6',[...values,size,(page-1)*size])).rows;
   return {items:items.map(item=>{const description=widgetDescription(item.component,item.description);return description===item.description?item:{...item,description};}),total,page,pageSize:size};
  },
  async save(db,id,input){
   if(!/^[a-f0-9]{24}$/.test(id||''))throw Object.assign(Error('Invalid widget ID'),{status:400});
   const v=parseWidget(input);
   const row=(await db.query('SELECT original,review_note FROM aitab_lite.public_widgets WHERE id=$1 FOR UPDATE',[id])).rows[0];
   if(!row)throw Object.assign(Error('Widget not found'),{status:404});
   if(v.published&&retired.has(row.original.component))throw Object.assign(Error('Retired widget cannot be published'),{status:409});
   if(v.published&&hasExternalIframe(row.original))throw Object.assign(Error('External iframe widget cannot be published'),{status:409});
   await db.query('UPDATE aitab_lite.public_widgets SET name=$2,description=$3,icon=$4,categories=$5,sort_order=$6,published=$7,recommended=$8 WHERE id=$1',[id,v.name,v.description,v.icon,v.categories,v.sortOrder,v.published,v.recommended]);return {id};
  },
  async remove(db,id){
   if(typeof id!=='string'||!/^[a-f0-9]{24}$/.test(id))throw Object.assign(Error('Invalid widget ID'),{status:400});
   const result=await db.query('DELETE FROM aitab_lite.public_widgets WHERE id=$1 RETURNING id',[id]);
   if(!result.rowCount)throw Object.assign(Error('Widget not found'),{status:404});return {id:result.rows[0].id};
  },
 };
}
