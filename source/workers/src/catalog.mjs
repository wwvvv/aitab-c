import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {createPublic} from '../../webos/ddli-lite/src/public.mjs';
import {createAppCenterHandler} from '../../webos/ddli-lite/src/app-center-handler.mjs';
import {parseWebsite,parseWebsiteQuery,parseAdminWebsiteQuery} from '../../webos/ddli-lite/src/website-contract.mjs';
import {parseWallpaper,parseWallpaperQuery,wallpaperCategories} from '../../webos/ddli-lite/src/wallpaper-contract.mjs';
import {parseWidgetQuery} from '../../webos/ddli-lite/src/widget-contract.mjs';
import {applicationKey,parseApplication,parseApplicationQuery} from '../../webos/ddli-lite/src/application-contract.mjs';
import {appCenterKey,appCenterRating,appCenterFailure} from '../../webos/ddli-lite/src/app-center-stats-contract.mjs';
import {isItabDestination,unavailableWidget} from './catalog-policy.mjs';
import {widgetDescription,widgetCover} from '../../webos/ddli-lite/src/widgets.mjs';
import {nativeIconUrl} from '../../webos/ddli-lite/src/app-icons.mjs';
import {session,guardedBatch} from './security.mjs';
import {applicationCapabilities} from './app-capabilities.mjs';
export {seedCatalog,catalogSeedRows,catalogSeedStatements} from './catalog-seed.mjs';
export {backendProcessingComponents,unavailableComponents} from './catalog-policy.mjs';

const fail=(status,message='Management request rejected')=>Object.assign(Error(message),{status});
const parse=row=>({...row,...('original'in row?{original:JSON.parse(row.original)}:{}),...('categories'in row?{categories:JSON.parse(row.categories)}:{}),...('tags'in row?{tags:JSON.parse(row.tags),media:JSON.parse(row.media)}:{}),...Object.fromEntries(['published','recommended','featured','requires_login','allow_iframe','show_cursor'].filter(k=>k in row).map(k=>[k,!!row[k]]))});
const usable=r=>r.published&&!unavailableWidget(r.original);
const widget=r=>({...r.original,_id:r.id,name:r.name,description:widgetDescription(r.original?.component,r.description),src:nativeIconUrl(r.original?.component,r.icon),cover_image:widgetCover(r.original),categorys:r.categories,requiresLogin:r.requires_login,tier:r.tier});
const tagsMap={efficiency:'productivity',tool:'utility',develop:'developer',design:'design',ideas:'utility',game:'game',others:'utility'};
const average=n=>Math.round(Number(n||0)*100)/100;
const numeric=r=>({adds:Number(r?.adds||0),ratingCount:Number(r?.ratingCount||0),ratingAverage:average(r?.ratingAverage)});
const nativeRow=(r,s,settings)=>{const tags=[...new Set(r.categories.map(c=>tagsMap[c]).filter(Boolean))],component=r.original?.component??null,capabilities=applicationCapabilities(component),media=[r.original?.media,r.original?.screenshots,r.original?.preview].flatMap(value=>Array.isArray(value)?value:typeof value==='string'?[value]:[]);return {key:'widget-'+r.id,kind:'native',id:r.id,name:r.name,description:widgetDescription(component,r.description),icon:nativeIconUrl(component,r.icon),cover:widgetCover(r.original),media,tags:tags.length?tags:['utility'],featured:r.recommended,published:r.published,sortOrder:r.sort_order,url:null,allowIframe:null,showCursor:null,component,nativeCategories:r.categories,reviewNote:r.review_note,requiresLogin:r.requires_login,tier:r.tier,capabilities,...(capabilities.includes('storage.book')&&settings?{settingsRevision:settings.revision,bookSlots:settings.book_slots,maxBookBytes:settings.max_book_bytes}:{}),...(capabilities.includes('storage.wallpaper')&&settings?{settingsRevision:settings.revision,wallpaperSlots:settings.wallpaper_slots}:{}),stats:numeric(s)};};
const latest=(a,b)=>a.kind!==b.kind?(a.kind==='native'?-1:1):a.kind==='native'?a.sortOrder-b.sortOrder||a.id.localeCompare(b.id):b.sortOrder-a.sortOrder||a.id.localeCompare(b.id);
const search=(q,...v)=>!q||v.some(x=>String(x??'').toLowerCase().includes(q.toLowerCase()));
const paged=(rows,page,size)=>{const total=rows.length;page=Math.min(page,Math.max(1,Math.ceil(total/size)));return {items:rows.slice((page-1)*size,page*size),total,page,pageSize:size};};
const publicPage=(rows,page,size)=>({code:200,data:rows.slice((page-1)*size,page*size),count:rows.length,page,size,pages:Math.ceil(rows.length/size)});
const id24=id=>{if(typeof id!=='string'||!/^[a-f0-9]{24}$/.test(id))throw fail(400);};
const uuid=id=>{if(typeof id!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))throw fail(400);};
export function createCatalogServices({db,origin,auth,csrfSecret,cookieName,allowLocal=false,weather,fetchImpl=globalThis.fetch}){
 const all=async(table,...credentials)=>{const statement=db.prepare('SELECT * FROM '+table);const result=credentials.length?(await guardedBatch(db,credentials[0],[statement],{admin:true}))[0]:await statement.all();return result.results.map(parse);};
 const change=async(token,statement)=>{const result=(await guardedBatch(db,token,[statement],{admin:true}))[0];if(!result.results?.length&&!result.meta?.changes)throw fail(404);};
 const websites={async listPublic(params){const {category,name,page,size}=parseWebsiteQuery(params);const rows=(await all('public_websites')).filter(r=>r.published&&!isItabDestination(r.url)&&(!category||r.categories.includes(category))&&search(name,r.name,r.url,r.description)).sort((a,b)=>a.sort_order-b.sort_order||a.name.localeCompare(b.name)||a.id.localeCompare(b.id));return {code:200,data:rows.slice((page-1)*size,page*size).map(r=>({_id:r.id,name:r.name,url:r.url,imgSrc:r.icon||'/icon/icon_192.png',src:r.icon||'/icon/icon_192.png',description:r.description,backgroundColor:r.background_color||'',type:'icon'})),count:rows.length,total:rows.length,provenance:'AiTab public website library'};}};
 const wallpaperOrder=(a,b)=>(b.first_published_at??-1)-(a.first_published_at??-1)||(a.latest_rank??Infinity)-(b.latest_rank??Infinity)||a.id.localeCompare(b.id);
 const wallpapers={categories:()=>({code:200,data:wallpaperCategories}),async listPublic(params){const {category,page,size,sortKey,seed}=parseWallpaperQuery(params);const rows=(await all('public_wallpapers')).filter(r=>r.published&&(!category||r.categories.includes(category)));if(sortKey==='random'){const salt=seed||String(Date.now());rows.sort((a,b)=>createHash('md5').update(a.id+salt).digest('hex').localeCompare(createHash('md5').update(b.id+salt).digest('hex'))||a.id.localeCompare(b.id));}else if(sortKey==='useTotal')rows.sort((a,b)=>(a.hot_rank??Infinity)-(b.hot_rank??Infinity)||(a.first_published_at??Infinity)-(b.first_published_at??Infinity)||a.id.localeCompare(b.id));else rows.sort(wallpaperOrder);return publicPage(rows.map(r=>({_id:r.id,raw:r.raw,thumb:r.thumb||r.raw,...(r.name?{name:r.name}:{})})),page,size);},async random(){const rows=(await all('public_wallpapers')).filter(r=>r.published);const r=rows[Math.floor(Math.random()*rows.length)];return r?{code:200,data:r.raw,thumb:r.thumb||r.raw}:{code:200,data:'',thumb:''};}};
 const widgets={async listPublic(params){const {category,q,page,size,sortKey}=parseWidgetQuery(params);const rows=(await all('public_widgets')).filter(r=>usable(r)&&(!category||r.categories.includes(category))&&search(q,r.name,r.description)).sort((a,b)=>(sortKey==='downloadCount'?Number(b.original.downloadCount||0)-Number(a.original.downloadCount||0):0)||a.sort_order-b.sort_order||a.id.localeCompare(b.id));return publicPage(rows.map(widget),page,size);},async random(){const rows=(await all('public_widgets')).filter(r=>usable(r)&&r.recommended);for(let i=rows.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[rows[i],rows[j]]=[rows[j],rows[i]];}return {code:200,data:rows.slice(0,6).map(widget)};}};
 const statItems=async()=>{const [adds,ratings]=await Promise.all([db.prepare('SELECT app_key,add_count FROM app_center_stats').all(),db.prepare('SELECT app_key,count(*) AS n,avg(rating) AS avg FROM app_center_ratings GROUP BY app_key').all()]);const result={};for(const r of adds.results)result[r.app_key]={adds:r.add_count,ratingCount:0,ratingAverage:0};for(const r of ratings.results)result[r.app_key]={...(result[r.app_key]||{adds:0}),ratingCount:r.n,ratingAverage:average(r.avg)};return result;};
 const validate=async key=>{const v=appCenterKey(key);if(v.kind!=='widget'||!(await all('public_widgets')).some(r=>r.id===key.slice(7)&&usable(r)))throw appCenterFailure(404,'应用不存在');return key;};
 const applications={async publicCatalog(){return {catalog:[],widgets:(await all('public_widgets')).filter(usable).sort((a,b)=>a.sort_order-b.sort_order||a.id.localeCompare(b.id)).map(r=>({...widget(r),recommended:r.recommended}))};}};
 const stats={
  async summary(token){
   let owner;if(token)try{owner=await session(db,token);}catch(e){if(e.status!==401)throw e;}
   const items=await statItems();if(!owner)return {authenticated:false,items,mine:{},acquired:{}};
   const [ratings,acquisitions]=await guardedBatch(db,token,[db.prepare('SELECT app_key,rating FROM app_center_ratings WHERE owner_id=?').bind(owner.id),db.prepare('SELECT app_key,name FROM app_center_acquisitions WHERE owner_id=?').bind(owner.id)]);
   return {authenticated:true,items,mine:Object.fromEntries(ratings.results.map(r=>[r.app_key,Number(r.rating)])),acquired:Object.fromEntries(acquisitions.results.map(r=>[r.app_key,r.name]))};
  },
  async addApp(value,token){
   const key=await validate(value);
   if(!token){const r=await db.prepare('INSERT INTO app_center_stats(app_key,add_count) VALUES(?,1) ON CONFLICT(app_key) DO UPDATE SET add_count=add_count+1 RETURNING add_count').bind(key).first();return {key,adds:r.add_count};}
   const owner=await session(db,token);
   const results=await guardedBatch(db,token,[
    db.prepare('INSERT INTO app_center_acquisitions(owner_id,app_key,name) SELECT ?,?,name FROM public_widgets WHERE id=? AND published=1 ON CONFLICT(owner_id,app_key) DO NOTHING').bind(owner.id,key,key.slice(7)),
    db.prepare('INSERT INTO app_center_stats(app_key,add_count) SELECT ?,1 WHERE changes()>0 ON CONFLICT(app_key) DO UPDATE SET add_count=add_count+1').bind(key),
    db.prepare('SELECT a.name,COALESCE(s.add_count,0) AS adds FROM app_center_acquisitions a LEFT JOIN app_center_stats s ON s.app_key=a.app_key WHERE a.owner_id=? AND a.app_key=?').bind(owner.id,key),
   ]);
   const row=results[2].results[0];if(!row)throw appCenterFailure(404,'应用不存在');
   return {key,adds:row.adds,acquired:{name:row.name}};
  },
  async rate(token,value,input){const key=await validate(value),rating=appCenterRating(input),owner=await session(db,token);const results=await guardedBatch(db,token,[db.prepare('INSERT INTO app_center_ratings(app_key,owner_id,rating,updated_at) VALUES(?,?,?,?) ON CONFLICT(app_key,owner_id) DO UPDATE SET rating=excluded.rating,updated_at=excluded.updated_at').bind(key,owner.id,rating,Date.now()),db.prepare('SELECT count(*) AS n,avg(rating) AS avg FROM app_center_ratings WHERE app_key=?').bind(key)]);const r=results[1].results[0];return {key,rating,ratingCount:r.n,ratingAverage:average(r.avg)};},
  async removeRating(token,value){const {key}=appCenterKey(value),owner=await session(db,token);const results=await guardedBatch(db,token,[db.prepare('DELETE FROM app_center_ratings WHERE app_key=? AND owner_id=?').bind(key,owner.id),db.prepare('SELECT count(*) AS n,avg(rating) AS avg FROM app_center_ratings WHERE app_key=?').bind(key)]);const r=results[1].results[0];return {key,rating:null,ratingCount:r.n,ratingAverage:average(r.avg)};}
 };
 const admin={
  async websites(token,params){const q=parseAdminWebsiteQuery(params);const rows=(await all('public_websites',token)).filter(r=>(!q.category||(q.category==='popular-only'?!r.categories.length:r.categories.includes(q.category)))&&search(q.q,r.name,r.url,r.description)&&(q.status==='all'||r.published===(q.status==='published'))).sort((a,b)=>a.sort_order-b.sort_order||a.name.localeCompare(b.name)||a.id.localeCompare(b.id)).map(r=>({id:r.id,name:r.name,url:r.url,icon:r.icon,category:r.category,categories:r.categories,description:r.description,sortOrder:r.sort_order,published:r.published}));return paged(rows,q.page,q.pageSize);},
  async saveWebsite(token,id,input){const v=parseWebsite(input),existing=!!id;if(id)uuid(id);else id=randomUUID();const vals=[v.name,v.url,v.icon,v.category,JSON.stringify(v.categories),v.description,v.sortOrder,+v.published];const stmt=existing?db.prepare('UPDATE public_websites SET name=?,url=?,icon=?,category=?,categories=?,description=?,sort_order=?,published=? WHERE id=? RETURNING id').bind(...vals,id):db.prepare('INSERT INTO public_websites(name,url,icon,category,categories,description,sort_order,published,id) VALUES(?,?,?,?,?,?,?,?,?) RETURNING id').bind(...vals,id);await change(token,stmt);return {id};},
  async deleteWebsite(token,id){uuid(id);await change(token,db.prepare('DELETE FROM public_websites WHERE id=? RETURNING id').bind(id));return {id};},
  async wallpapers(token,params){const q=parseWallpaperQuery(params,true);const rows=(await all('public_wallpapers',token)).filter(r=>(!q.category||r.categories.includes(q.category))&&search(q.q,r.id,r.name,r.raw)&&(q.status==='all'||r.published===(q.status==='published'))).sort(wallpaperOrder).map(r=>({id:r.id,name:r.name,raw:r.raw,thumb:r.thumb,categories:r.categories,published:r.published,hotRank:r.hot_rank}));return paged(rows,q.page,q.size);},
  async saveWallpaper(token,id,input){const v=parseWallpaper(input),existing=!!id;if(id)id24(id);else id=randomBytes(12).toString('hex');const vals=[v.name,v.raw,v.thumb,JSON.stringify(v.categories),+v.published];const stmt=existing?db.prepare('UPDATE public_wallpapers SET name=?,raw=?,thumb=?,categories=?,published=?,first_published_at=CASE WHEN ? AND latest_rank IS NULL THEN COALESCE(first_published_at,?) ELSE first_published_at END WHERE id=? RETURNING id').bind(...vals,+v.published,Date.now(),id):db.prepare('INSERT INTO public_wallpapers(name,raw,thumb,categories,published,first_published_at,id) VALUES(?,?,?,?,?,?,?) RETURNING id').bind(...vals,v.published?Date.now():null,id);await change(token,stmt);return {id};},
  async deleteWallpaper(token,id){id24(id);await change(token,db.prepare('DELETE FROM public_wallpapers WHERE id=? RETURNING id').bind(id));return {id};},
  async apps(token,params){const q=parseApplicationQuery(params);const [native,s,settings]=await Promise.all([all('public_widgets',token),statItems(),db.prepare('SELECT revision,wallpaper_slots,book_slots,max_book_bytes FROM asset_settings WHERE singleton=1').first()]);const rows=native.filter(r=>!unavailableWidget(r.original)).map(r=>nativeRow(r,s['widget-'+r.id],settings));const summary={total:rows.length,web:0,native:rows.length,published:rows.filter(r=>r.published).length,unpublished:rows.filter(r=>!r.published).length};const filtered=rows.filter(r=>(q.kind==='all'||r.kind===q.kind)&&(!q.category||r.tags.includes(q.category))&&(q.status==='all'||r.published===(q.status==='published'))&&(q.featured==='all'||r.featured===(q.featured==='yes'))&&search(q.q,r.key,r.id,r.name,r.description,r.url,r.component,...r.tags)).sort((a,b)=>(q.sort==='hot'?b.stats.adds-a.stats.adds:q.sort==='rated'?Number(b.stats.ratingCount>0)-Number(a.stats.ratingCount>0)||b.stats.ratingAverage-a.stats.ratingAverage||b.stats.ratingCount-a.stats.ratingCount:0)||latest(a,b));return {...paged(filtered,q.page,q.pageSize),summary};},
  async saveApp(token,key,input){
   const {kind,id}=applicationKey(key),v=parseApplication(kind,input);if(kind!=='native')throw fail(404);
   const row=(await all('public_widgets',token)).find(r=>r.id===id);if(!row||unavailableWidget(row.original))throw fail(404);
   const capabilities=applicationCapabilities(row.original?.component);
   if(v.wallpaperSlots!==undefined&&!capabilities.includes('storage.wallpaper')||(v.bookSlots!==undefined||v.maxBookBytes!==undefined)&&!capabilities.includes('storage.book'))throw fail(400);
   const statements=[];
   if(v.expectedSettingsRevision!==undefined)statements.push(db.prepare('INSERT INTO file_guards(valid) SELECT 0 WHERE NOT EXISTS (SELECT 1 FROM asset_settings WHERE singleton=1 AND revision=?)').bind(v.expectedSettingsRevision));
   statements.push(v.media===undefined
    ? db.prepare('UPDATE public_widgets SET name=?,description=?,icon=?,categories=?,sort_order=?,published=?,recommended=? WHERE id=? RETURNING id').bind(v.name,v.description,v.icon,JSON.stringify(v.categories),v.sortOrder,+v.published,+v.recommended,id)
    : db.prepare("UPDATE public_widgets SET name=?,description=?,icon=?,categories=?,sort_order=?,published=?,recommended=?,original=json_remove(json_set(original,'$.media',json(?)),'$.screenshots','$.preview') WHERE id=? RETURNING id").bind(v.name,v.description,v.icon,JSON.stringify(v.categories),v.sortOrder,+v.published,+v.recommended,JSON.stringify(v.media),id));
   if(capabilities.includes('storage.book')&&v.expectedSettingsRevision!==undefined)statements.push(db.prepare('UPDATE asset_settings SET book_slots=COALESCE(?,book_slots),max_book_bytes=COALESCE(?,max_book_bytes),revision=revision+1 WHERE singleton=1').bind(v.bookSlots??null,v.maxBookBytes??null));
   if(capabilities.includes('storage.wallpaper')&&v.expectedSettingsRevision!==undefined)statements.push(db.prepare('UPDATE asset_settings SET wallpaper_slots=?,revision=revision+1 WHERE singleton=1').bind(v.wallpaperSlots));
   try{await guardedBatch(db,token,statements,{admin:true});}catch(error){if(/file_state_conflict/.test(error.message))throw fail(409);throw error;}
   return {key};
  },
  async deleteApp(token,key){const {kind,id}=applicationKey(key);await change(token,db.prepare('DELETE FROM '+(kind==='native'?'public_widgets':'app_center_apps')+' WHERE id=? RETURNING id').bind(id));return {key};}
 };
 const configured=new URL(origin),local=allowLocal&&configured.origin===origin&&configured.protocol==='http:'&&['localhost','127.0.0.1'].includes(configured.hostname);
 const adapterOrigin=local?'http://127.0.0.1:18139':origin;
 const adapter=createPublic({origin:adapterOrigin,allowTestOrigin:local,websites,wallpapers,widgets,weather,fetchImpl});
 const publicApi=local?{...adapter,handle(request){const url=new URL(request.url);const headers=new Headers(request.headers);if(headers.has('origin'))headers.set('origin',headers.get('origin')===origin?adapterOrigin:'null');return adapter.handle(new Request(adapterOrigin+url.pathname+url.search,new Request(request,{headers})));}}:adapter;
 const appCenterHandler=createAppCenterHandler({stats,applications,origin,csrfSecret,cookieName,allowLocal});
 return {publicApi,appCenterHandler,admin};
}
