import {parseWidget} from './widget-contract.mjs';

export const applicationCategories=['game','productivity','cross-border-ecommerce','design','developer','education','media','utility'];
const fail=()=>Object.assign(Error('Application request rejected'),{status:400});
export function applicationKey(value){
 if(typeof value!=='string'||!/^(web|widget)-[a-f0-9]{24}$/.test(value))throw fail();
 return {kind:value.startsWith('web-')?'web':'native',id:value.startsWith('web-')?value:value.slice(7)};
}
export function parseApplicationQuery(params=new URLSearchParams()){
 const q=(params.get('q')||'').trim(),kind=params.get('kind')||'all',category=params.get('category')||'',status=params.get('status')||'all',featured=params.get('featured')||'all',sort=params.get('sort')||'latest';
 const page=Number(params.get('page')||1),pageSize=Number(params.get('pageSize')||20);
 if(q.length>120||!['all','web','native'].includes(kind)||!['',...applicationCategories].includes(category)||!['all','published','unpublished'].includes(status)||!['all','yes','no'].includes(featured)||!['latest','hot','rated'].includes(sort)||!Number.isSafeInteger(page)||page<1||page>10000||!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>100)throw fail();
 return {q,kind,category,status,featured,sort,page,pageSize};
}
export function parseApplication(kind,input){
 if(!input||typeof input!=='object'||Array.isArray(input))throw fail();
 if(kind==='native'){
  if(Object.keys(input).some(k=>!['name','description','icon','nativeCategories','featured','published','sortOrder','media','wallpaperSlots','bookSlots','maxBookBytes','expectedSettingsRevision'].includes(k)))throw fail();
  const configuring=['wallpaperSlots','bookSlots','maxBookBytes'].some(key=>Object.hasOwn(input,key));
  if(configuring!==Object.hasOwn(input,'expectedSettingsRevision')||configuring&&(!Number.isSafeInteger(input.expectedSettingsRevision)||input.expectedSettingsRevision<0))throw fail();
  if(input.wallpaperSlots!==undefined&&(!Number.isSafeInteger(input.wallpaperSlots)||input.wallpaperSlots<1||input.wallpaperSlots>1000))throw fail();
  if(input.bookSlots!==undefined&&(!Number.isSafeInteger(input.bookSlots)||input.bookSlots<1||input.bookSlots>1000))throw fail();
  if(input.maxBookBytes!==undefined&&(!Number.isSafeInteger(input.maxBookBytes)||input.maxBookBytes<1||input.maxBookBytes>15*1024*1024))throw fail();
  if(input.media!==undefined){
   if(!Array.isArray(input.media)||input.media.length>50)throw fail();
   for(const value of input.media){
    if(typeof value!=='string'||!value||value.length>2048||/[\x00-\x20\x7f\\]/.test(value))throw fail();
    if(!/^\/(?!\/)/.test(value))try{const url=new URL(value);if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error();}catch{throw fail();}
   }
  }
  const v=parseWidget({name:input.name,description:input.description,icon:input.icon,categories:input.nativeCategories,recommended:input.featured,published:input.published,sortOrder:input.sortOrder});
  return {...v,...(input.media!==undefined?{media:[...input.media]}:{}),...(configuring?{expectedSettingsRevision:input.expectedSettingsRevision}:{}),...(input.wallpaperSlots!==undefined?{wallpaperSlots:input.wallpaperSlots}:{}),...(input.bookSlots!==undefined?{bookSlots:input.bookSlots}:{}),...(input.maxBookBytes!==undefined?{maxBookBytes:input.maxBookBytes}:{})};
 }
 const fields=['name','description','url','icon','cover','media','tags','featured','published','sortOrder','allowIframe','showCursor'];
 if(Object.keys(input).some(k=>!fields.includes(k)))throw fail();
 const text=(value,max,multiline=false)=>{if(typeof value!=='string'||value.length>max||(multiline?/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/:/[\x00-\x1f\x7f]/).test(value))throw fail();return value.trim();};
 const url=(value,empty=false)=>{value=text(value,2048);if(empty&&!value)return value;try{const u=new URL(value);if(!['http:','https:'].includes(u.protocol)||u.username||u.password||/\s/.test(value))throw Error();}catch{throw fail();}return value;};
 const name=text(input.name,160),description=text(input.description,20000,true);
 if(!name||!Array.isArray(input.tags)||input.tags.length>50||!Array.isArray(input.media)||input.media.length>50||!Number.isInteger(input.sortOrder)||input.sortOrder<0||input.sortOrder>1000000||['featured','published','allowIframe','showCursor'].some(k=>typeof input[k]!=='boolean'))throw fail();
 const tags=input.tags.map(tag=>text(tag,100));if(tags.some(tag=>!tag)||new Set(tags).size!==tags.length)throw fail();
 return {name,description,url:url(input.url),icon:url(input.icon,true),cover:url(input.cover,true),media:input.media.map(x=>url(x)),tags,featured:input.featured,published:input.published,sortOrder:input.sortOrder,allowIframe:input.allowIframe,showCursor:input.showCursor};
}
