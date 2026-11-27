// Match the original 2.3.31 Add Website tabs. No new category UI is needed.
export const websiteCategories=['browser','ai','','app','news','music','tech','photos','life','education','entertainment','shopping','social','read','sports','finance','others'];
const fail=status=>Object.assign(Error('Website request rejected'),{status});
export function parseAdminWebsiteQuery(params=new URLSearchParams()){
 const q=(params.get('q')||'').trim(),category=params.get('category')||'',status=params.get('status')||'all';
 const page=Number(params.get('page')||1),pageSize=Number(params.get('pageSize')||20);
 if(q.length>120||!websiteCategories.includes(category)&&category!=='popular-only'||!['all','published','unpublished'].includes(status)||!Number.isSafeInteger(page)||page<1||page>10000||!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>100)throw fail(400);
 return {q,category,status,page,pageSize};
}
export function parseWebsiteQuery(params){
 const category=params.get('type')||'',name=(params.get('name')||'').trim();
 const page=Number(params.get('page')||1),size=Number(params.get('size')||40);
 if(!websiteCategories.includes(category)||name.length>120||!Number.isSafeInteger(page)||page<1||page>10000||!Number.isSafeInteger(size)||size<1||size>100)throw fail(400);
 return {category,name,page,size};
}
export function parseWebsite(input){
 const fields=['name','url','icon','category','categories','description','sortOrder','published'];
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!fields.includes(k)))throw fail(400);
 function text(key,max,optional=false){const value=input[key]??(optional?'':undefined);if(typeof value!=='string'||value.length>max||/[\x00-\x1f\x7f]/.test(value)||!optional&&!value.trim())throw fail(400);return value.trim();}
 function url(key,optional=false){const value=text(key,2000,optional);if(optional&&!value)return '';try{const u=new URL(value);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw Error();return u.href;}catch{throw fail(400);}}
 const categories=input.categories??(websiteCategories.includes(input.category)?input.category?[input.category]:[]:undefined);
 if(!Array.isArray(categories)||categories.length>16||new Set(categories).size!==categories.length||categories.some(c=>!c||!websiteCategories.includes(c)))throw fail(400);
 if(input.category!==undefined&&input.category!==(categories[0]||''))throw fail(400);
 const value={name:text('name',160),url:url('url'),icon:url('icon',true),category:categories[0]||'',categories:[...categories],description:text('description',1200,true),sortOrder:input.sortOrder,published:input.published};
 if(!Number.isInteger(value.sortOrder)||value.sortOrder<0||value.sortOrder>1000000||typeof value.published!=='boolean')throw fail(400);
 return value;
}
