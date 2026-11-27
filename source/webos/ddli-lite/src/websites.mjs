import {randomUUID} from 'node:crypto';

import {parseWebsite,parseWebsiteQuery,parseAdminWebsiteQuery} from './website-contract.mjs';
export {websiteCategories,parseWebsite,parseWebsiteQuery} from './website-contract.mjs';
const fail=status=>Object.assign(Error('Website request rejected'),{status});
export function createWebsites({pool}){
 return {
  async listPublic(params=new URLSearchParams()){
   const {category,name,page,size}=parseWebsiteQuery(params);
   const values=[category,name];
   const where="published AND ($1='' OR $1=ANY(categories)) AND ($2='' OR position(lower($2) in lower(name||' '||url||' '||description))>0)";
   const total=Number((await pool.query('SELECT count(*) AS total FROM aitab_lite.public_websites WHERE '+where,values)).rows[0].total);
   const rows=(await pool.query('SELECT id,name,url,icon,description,background_color FROM aitab_lite.public_websites WHERE '+where+' ORDER BY sort_order,name,id LIMIT $3 OFFSET $4',[...values,size,(page-1)*size])).rows;
   return {code:200,data:rows.map(row=>({_id:row.id,name:row.name,url:row.url,imgSrc:row.icon||'/icon/icon_192.png',src:row.icon||'/icon/icon_192.png',description:row.description,backgroundColor:row.background_color||'',type:'icon'})),count:total,total,provenance:'DDLI public website library'};
  },
  async list(db,params){
   const query=parseAdminWebsiteQuery(params),{q,category,status,pageSize}=query,values=[category,q,status];
   const where="($1='' OR CASE WHEN $1='popular-only' THEN cardinality(categories)=0 ELSE $1=ANY(categories) END) AND ($2='' OR position(lower($2) in lower(name||' '||url||' '||description))>0) AND ($3='all' OR published=($3='published'))";
   const total=Number((await db.query('SELECT count(*) AS total FROM aitab_lite.public_websites WHERE '+where,values)).rows[0].total);
   const page=Math.min(query.page,Math.max(1,Math.ceil(total/pageSize)));
   const items=(await db.query('SELECT id,name,url,icon,category,categories,description,sort_order AS "sortOrder",published FROM aitab_lite.public_websites WHERE '+where+' ORDER BY sort_order,name,id LIMIT $4 OFFSET $5',[...values,pageSize,(page-1)*pageSize])).rows;
   return {items,total,page,pageSize};
  },
  async save(db,id,input){
   const v=parseWebsite(input),values=[id||randomUUID(),v.name,v.url,v.icon,v.category,v.description,v.sortOrder,v.published,v.categories];
   if(id&&!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))throw fail(400);
   const sql=id?'UPDATE aitab_lite.public_websites SET name=$2,url=$3,icon=$4,category=$5,description=$6,sort_order=$7,published=$8,categories=$9 WHERE id=$1 RETURNING id':'INSERT INTO aitab_lite.public_websites(id,name,url,icon,category,description,sort_order,published,categories) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id';
   const result=await db.query(sql,values);if(!result.rowCount)throw fail(404);return {id:values[0]};
  },
  async remove(db,id){
   if(typeof id!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))throw fail(400);
   const result=await db.query('DELETE FROM aitab_lite.public_websites WHERE id=$1 RETURNING id',[id]);
   if(!result.rowCount)throw fail(404);return {id:result.rows[0].id};
  },
 };
}
