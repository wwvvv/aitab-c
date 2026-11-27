const desktopKeys=['baseConfig','navConfig','unionConfig','ddli2331-guest-template'];
const identityKeys=['ddli2331-cache-owner','token'];
const capture=(storage,keys)=>Object.fromEntries(keys.map(key=>[key,storage.getItem(key)]));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function writeDesktopCache(storage,values){
 if(Object.keys(values).some(key=>!desktopKeys.includes(key)))throw Error('非桌面缓存不可重置');
 const before=capture(storage,Object.keys(values)),written=[];
 try{for(const [key,value] of Object.entries(values)){written.push(key);storage.setItem(key,value);}}
 catch(error){
  const failures=[];
  for(const key of written.reverse())try{if(before[key]===null)storage.removeItem(key);else storage.setItem(key,before[key]);}catch(failure){failures.push(failure)}
  if(failures.length)throw new AggregateError([error,...failures],'本机缓存恢复未完成，请勿继续操作');
  throw error;
 }
}
export async function readResetTemplate(fetchImpl,version){
 const response=await fetchImpl('/catalog/desktop-template'+(version?'?templateVersion='+encodeURIComponent(version):''),
  {credentials:'same-origin',cache:'no-store',redirect:'error'});
 const body=await response.json(),value=body.data;
 if(!response.ok||body.code!==200||typeof value?.version!=='string'||!/^[1-9]\d{0,17}$/.test(value.version)||
  typeof value.contentHash!=='string'||!/^[a-f0-9]{64}$/.test(value.contentHash)||!Array.isArray(value.navConfig)||
  !value.baseConfig||typeof value.baseConfig!=='object'||Array.isArray(value.baseConfig)||!Array.isArray(value.unionConfig)||
  version&&value.version!==version)throw Error('默认桌面版本无法确认，请重新预览');
 return value;
}
export function createGuestDesktopReset({storage,fetchImpl,readIdentity,confirm,flush=async()=>{}}){
 let busy=false;
 return async kind=>{
  if(!['base','icon'].includes(kind))throw Error('未知重置类型');
  if(busy)throw Error('已有重置操作，请等待完成');
  busy=true;
  try{
   await flush();
   if(await readIdentity())throw Error('账号已变化，请重新加载页面');
   const before=capture(storage,[...desktopKeys,...identityKeys]);
   if(before.token||before['ddli2331-cache-owner'])throw Error('账号缓存尚未清理，请重新加载页面');
   const check=()=>{if(!same(before,capture(storage,[...desktopKeys,...identityKeys])))throw Error('预览期间桌面或账号已变化，请重新预览')};
   const template=await readResetTemplate(fetchImpl);check();
   if(await confirm({kind,template:structuredClone(template)})!==true)return {cancelled:true};
   check();await flush();check();
   const verified=await readResetTemplate(fetchImpl,template.version);check();
   if(!same(template,verified))throw Error('模板内容已变化，请重新预览');
   if(await readIdentity())throw Error('账号已变化，请重新加载页面');
   check();
   let previous={};try{previous=JSON.parse(before['ddli2331-guest-template']||'{}')}catch{}
   if(!previous||typeof previous!=='object'||Array.isArray(previous))previous={};
   const stamp={version:template.version,contentHash:template.contentHash};
   const lineage={...previous,[kind]:stamp};
   const values=kind==='icon'?{navConfig:JSON.stringify(template.navConfig),unionConfig:JSON.stringify(template.unionConfig)}:
    {baseConfig:JSON.stringify(template.baseConfig)};
   writeDesktopCache(storage,{...values,'ddli2331-guest-template':JSON.stringify(lineage)});
   return {cancelled:false,kind,templateVersion:template.version};
  }finally{busy=false;}
 };
}

export async function readResetIdentity(fetchImpl){
 const response=await fetchImpl('/dtab/auth/session',{credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'X-Dtab-Client':'newtab-v1'}});
 if(response.status===401)return null;
 const body=await response.json();
 if(!response.ok||body.code!==200||!body.data?.authenticated||!body.data.user?.userId)throw Error('无法确认账号状态，请刷新重试');
 return body.data.user;
}
export function createDesktopReset({storage,fetchImpl,bridge,flush,confirm,reload}){
 let busy=false;
 const readIdentity=()=>readResetIdentity(fetchImpl);
 const guest=createGuestDesktopReset({storage,fetchImpl,readIdentity,flush,confirm});
 return async kind=>{
  if(!['base','icon'].includes(kind))throw Error('未知重置类型');
  if(busy)throw Error('已有重置操作，请等待完成');
  busy=true;
  try{
   const user=await readIdentity();
   if(!user){const result=await guest(kind);if(!result.cancelled)reload();return result;}
   await flush();
   const expected=await bridge.previewDesktop();
   if(expected.userId!==user.userId)throw Error('账号已变化，请重新预览');
   const before=capture(storage,[...desktopKeys,...identityKeys]);
   const check=()=>{if(!same(before,capture(storage,[...desktopKeys,...identityKeys])))throw Error('预览期间桌面或账号已变化，请重新预览')};
   const template=await readResetTemplate(fetchImpl);check();
   if(await confirm({kind,template:structuredClone(template)})!==true)return {cancelled:true};
   check();await flush();check();
   const after=await readIdentity();check();
   if(after?.userId!==user.userId)throw Error('账号已变化，请重新预览');
   // Server validates the exact publication and CAS revision at commit time.
   const result=await bridge.resetDesktop({kind,templateVersion:template.version,templateContentHash:template.contentHash},expected);
   return {cancelled:false,kind,result};
  }finally{busy=false;}
 };
}
