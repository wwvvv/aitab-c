export const DEFAULT_SITE_BASICS=Object.freeze({name:'AiTab',icon:'',description:'AiTab 个性化新标签页',helpUrl:'',contactUrl:''});
const reject=()=>{throw Object.assign(Error('Invalid site basics'),{status:400});};
export function parseSiteBasics(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==5||Object.keys(input).some(k=>!Object.hasOwn(DEFAULT_SITE_BASICS,k)))reject();
 const value={};
 for(const [key,max] of [['name',80],['icon',2000],['description',500],['helpUrl',2000],['contactUrl',2000]]){
  if(typeof input[key]!=='string'||input[key].length>max||/[\x00-\x1f\x7f]/.test(input[key]))reject();
  value[key]=input[key].trim();
 }
 if(!value.name)reject();
 for(const key of ['icon','helpUrl','contactUrl'])if(value[key]){
  let url;try{url=new URL(value[key]);}catch{reject();}
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password)reject();
 }
 return value;
}
export const siteSettingsPaths=new Set(['/dtab/site-settings','/dtab/site/help','/dtab/site/contact']);
export function createSiteSettingsHandler({db,origin,site}){
 const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
 return async request=>{
  const url=new URL(request.url);
  if(url.origin!==origin)return new Response(null,{status:403,headers});
  if(!siteSettingsPaths.has(url.pathname))return new Response(null,{status:404,headers});
  if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{...headers,Allow:'GET, HEAD'}});
  try{
   const row=await db.prepare('SELECT site_basics FROM site_settings WHERE singleton=1').first();
   const value=parseSiteBasics(row ? JSON.parse(row.site_basics) : DEFAULT_SITE_BASICS);
   if(url.pathname==='/dtab/site-settings'){
    const data=site?{...value,name:site.name,icon:site.icon,description:site.description,title:site.title}:value;
    return new Response(request.method==='HEAD'?null:JSON.stringify({code:200,data}),{headers:{...headers,'Content-Type':'application/json; charset=utf-8'}});
   }
   const help=url.pathname.endsWith('/help'),target=help?value.helpUrl:value.contactUrl;
   if(target)return new Response(null,{status:302,headers:{...headers,Location:target}});
   return new Response(request.method==='HEAD'?null:`本站尚未设置${help?'帮助':'联系'}链接，请联系管理员。`,{headers:{...headers,'Content-Type':'text/plain; charset=utf-8'}});
  }catch{return Response.json({code:503,msg:'网站信息暂不可用'},{status:503,headers});}
 };
}
