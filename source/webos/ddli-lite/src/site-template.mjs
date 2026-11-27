// Repair only the original default countdown's known broken appearance.
// Personal desktops and all other template items remain untouched.
function repairDefaultCountdown(desktop){
 const repair=items=>items.map(item=>{
  if(!item||typeof item!=='object')return item;
  let result=item;
  if(item.component==='countdown'&&item.id==='XH4chhkPCCynjgtUk2Ued'&&
     item.config?.bgColor==='/itab-assets/bda35d7ebe0efa7598c48fc648c7c28b.jpg'&&item.config?.textColor==='#fff'){
   result={...item,config:{...item.config,bgColor:'#ffffff',textColor:'#666666'}};
  }
  if(Array.isArray(item.children))result={...result,children:repair(item.children)};
  return result;
 });
 return Array.isArray(desktop?.navConfig)?{...desktop,navConfig:repair(desktop.navConfig)}:desktop;
}

// Public template reads site settings only. It never updates member documents.
export function createSiteTemplate({fallback,readDefault,createTemplate}){
 async function currentTemplate(){
  const custom=await readDefault();
  return custom==null?fallback:createTemplate(repairDefaultCountdown(custom));
 }
 return {async snapshot(version){
  const value=(await currentTemplate()).snapshot();
  if(value.version!==version)throw Object.assign(Error('Template version no longer available'),{status:404});
  return value;
 },async handle(request){
  if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{'Cache-Control':'no-store'}});
  try{
  const current=await currentTemplate();
  return current.handle(request);
  }catch{return Response.json({code:503,msg:'Default template unavailable'},{status:503,headers:{'Cache-Control':'no-store'}})}
 }};
}

