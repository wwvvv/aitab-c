import {applicationKey,parseApplication,parseApplicationQuery} from './application-contract.mjs';
import {createWidgets,widgetDescription,widgetCover} from './widgets.mjs';
import {retiredComponents} from './retired-components.mjs';
import {localIframeSql} from './external-iframe-components.mjs';
import {nativeIconUrl} from './app-icons.mjs';

const nativeCategory={efficiency:'productivity',tool:'utility',develop:'developer',design:'design',ideas:'utility',game:'game',others:'utility'};
const publicWidget=r=>({...r.original,_id:r.id,name:r.name,description:widgetDescription(r.original?.component,r.description),src:nativeIconUrl(r.original?.component,r.icon),cover_image:widgetCover(r.original),categorys:r.categories,requiresLogin:r.requires_login,tier:r.tier,recommended:r.recommended});
const numericStats=r=>({adds:Number(r?.add_count||0),ratingCount:Number(r?.rating_count||0),ratingAverage:Math.round(Number(r?.rating_average||0)*100)/100});
const nativeTags=categories=>{const tags=[...new Set(categories.map(c=>nativeCategory[c]).filter(Boolean))];return tags.length?tags:['utility'];};
const webRow=(r,stats)=>({key:r.id,kind:'web',id:r.id,name:r.name,description:r.description,icon:r.icon_url,cover:r.cover_image,media:r.media,tags:r.tags,featured:r.featured,published:r.published,sortOrder:r.sort_order,url:r.url,allowIframe:r.allow_iframe,showCursor:r.show_cursor,component:null,nativeCategories:[],reviewNote:'',requiresLogin:false,tier:'free',stats:numericStats(stats)});
const nativeRow=(r,stats)=>({key:'widget-'+r.id,kind:'native',id:r.id,name:r.name,description:widgetDescription(r.original?.component,r.description),icon:nativeIconUrl(r.original?.component,r.icon),cover:widgetCover(r.original),media:[],tags:nativeTags(r.categories),featured:r.recommended,published:r.published,sortOrder:r.sort_order,url:null,allowIframe:null,showCursor:null,component:r.original?.component??null,nativeCategories:r.categories,reviewNote:r.review_note,requiresLogin:r.requires_login,tier:r.tier,stats:numericStats(stats)});
const latest=(a,b)=>a.kind!==b.kind?(a.kind==='native'?-1:1):a.kind==='native'?a.sortOrder-b.sortOrder||a.id.localeCompare(b.id):b.sortOrder-a.sortOrder||a.id.localeCompare(b.id);
const compare=(mode,a,b)=>mode==='hot'?b.stats.adds-a.stats.adds||latest(a,b):mode==='rated'?Number(b.stats.ratingCount>0)-Number(a.stats.ratingCount>0)||b.stats.ratingAverage-a.stats.ratingAverage||b.stats.ratingCount-a.stats.ratingCount||latest(a,b):latest(a,b);
export function createApplications({pool}){
 const widgets=createWidgets({pool});
 return {
  async list(db,params){
   const query=parseApplicationQuery(params);
   const web=(await db.query('SELECT * FROM aitab_lite.app_center_apps')).rows;
   const native=(await db.query('SELECT * FROM aitab_lite.public_widgets')).rows;
   const statistics=(await db.query(`SELECT COALESCE(s.app_key,r.app_key) AS app_key,s.add_count,r.rating_count,r.rating_average
    FROM aitab_lite.app_center_stats s FULL JOIN (SELECT app_key,count(*) AS rating_count,avg(rating) AS rating_average FROM aitab_lite.app_center_ratings GROUP BY app_key) r ON r.app_key=s.app_key`)).rows;
   const stats=new Map(statistics.map(row=>[row.app_key,row]));
   const all=[...web.map(r=>webRow(r,stats.get(r.id))),...native.map(r=>nativeRow(r,stats.get('widget-'+r.id)))];
   const summary={total:all.length,web:web.length,native:native.length,published:all.filter(r=>r.published).length,unpublished:all.filter(r=>!r.published).length};
   const needle=query.q.toLowerCase();
   const filtered=all.filter(r=>(query.kind==='all'||r.kind===query.kind)&&(!query.category||r.tags.includes(query.category))&&(query.status==='all'||r.published===(query.status==='published'))&&(query.featured==='all'||r.featured===(query.featured==='yes'))&&(!needle||[r.key,r.id,r.name,r.description,r.url||'',r.component||'',...r.tags].some(value=>value.toLowerCase().includes(needle)))).sort((a,b)=>compare(query.sort,a,b));
   const total=filtered.length,page=Math.min(query.page,Math.max(1,Math.ceil(total/query.pageSize)));
   return {items:filtered.slice((page-1)*query.pageSize,page*query.pageSize),total,page,pageSize:query.pageSize,summary};
  },
  async save(db,key,input){
   const {kind,id}=applicationKey(key),v=parseApplication(kind,input);
   if(kind==='native'){await widgets.save(db,id,{name:v.name,description:v.description,icon:v.icon,categories:v.categories,sortOrder:v.sortOrder,published:v.published,recommended:v.recommended});return {key};}
   if(v.published)throw Object.assign(Error('External URL applications cannot be published'),{status:409});
   const result=await db.query(`UPDATE aitab_lite.app_center_apps SET name=$2,description=$3,url=$4,icon_url=$5,cover_image=$6,media=$7,tags=$8,featured=$9,published=$10,sort_order=$11,allow_iframe=$12,show_cursor=$13,updated_at=now() WHERE id=$1 RETURNING id`,[id,v.name,v.description,v.url,v.icon,v.cover,v.media,v.tags,v.featured,v.published,v.sortOrder,v.allowIframe,v.showCursor]);
   if(!result.rowCount)throw Object.assign(Error('Application not found'),{status:404});return {key};
  },
  async remove(db,key){
   const {kind,id}=applicationKey(key);
   if(kind==='native'){await widgets.remove(db,id);return {key};}
   const result=await db.query('DELETE FROM aitab_lite.app_center_apps WHERE id=$1 RETURNING id',[id]);
   if(!result.rowCount)throw Object.assign(Error('Application not found'),{status:404});return {key};
  },
  async publicCatalog(){
   const native=(await pool.query("SELECT * FROM aitab_lite.public_widgets WHERE published AND "+localIframeSql+" AND (original->>'component' IS NULL OR NOT (original->>'component'=ANY($1::text[]))) ORDER BY sort_order,id",[retiredComponents])).rows;
   return {catalog:[],widgets:native.map(publicWidget)};
  }
 };
}
