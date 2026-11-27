import {identityGuard} from './identity-guard.mjs';
import {createIdentityApi} from './identity-api.mjs';

async function json(path, options={}) {
  const response=await fetch(path,{credentials:'same-origin',cache:'no-store',...options});
  const body=await response.json();
  if(!response.ok||body.code!==200)throw Object.assign(new Error(body.msg||'应用中心请求失败'),{status:response.status});
  return body.data;
}
async function session(){
  let value;
  try{value=await createIdentityApi().session();}
  catch(error){if(error.status!==401)throw error;value=null;}
  identityGuard.check(value?.user??null);
  return value?{authenticated:true,user:value.user,csrfToken:value.csrfToken}:{authenticated:false,user:null};
}
export async function loadAppCenterStats(){
  const before=await session(),value=await json('/dtab/app-center/stats'),after=await session();
  if((before.user?.userId??null)!==(after.user?.userId??null)||Boolean(value.authenticated)!==Boolean(after.authenticated))throw new Error('登录状态已变化，请重试');
  return {...value,user:after.user??null};
}
export async function reportAppCenterAdd(key){
  const headers={'Content-Type':'application/json','X-Dtab-Client':'newtab-v1'};
  const before=await session();
  if(before.authenticated){
    if(!before.user?.userId||!before.csrfToken)throw new Error('登录状态无效，请重试');
    headers['X-Dtab-CSRF']=before.csrfToken;
  }
  const value=await json('/dtab/app-center/adds',{method:'POST',headers,body:JSON.stringify({key})});
  if(value.acquired){
    const after=await session();
    if(before.user?.userId!==after.user?.userId||before.csrfToken!==after.csrfToken)throw new Error('登录状态已变化，请重试');
  }
  return value;
}
async function changeRating(key,method,rating,expectedUser){
  const before=await session();
  if(!before.authenticated||!before.user?.userId||!before.csrfToken)throw Object.assign(new Error('请先登录'),{status:401});
  if(method==='DELETE'&&before.user.userId!==expectedUser)throw new Error('账号已切换，请刷新后再删除评分');
  const value=await json('/dtab/app-center/rating',{method,headers:{'Content-Type':'application/json','X-Dtab-Client':'newtab-v1','X-Dtab-CSRF':before.csrfToken},body:JSON.stringify(method==='PUT'?{key,rating}:{key})});
  const after=await session();
  if(before.user.userId!==after.user?.userId||before.csrfToken!==after.csrfToken)throw new Error('登录状态已变化，请重试');
  return value;
}
export const rateAppCenterApp=(key,rating)=>changeRating(key,'PUT',rating);
export const removeAppCenterRating=(key,expectedUser)=>changeRating(key,'DELETE',undefined,expectedUser);
export function ensureWidgetPreviewStyles(){
  const href='/assets/widget-icon-item-Qu36cq7q.css';
  if(document.querySelector('link[data-ddli-widget-preview]'))return;
  const link=document.createElement('link');link.rel='stylesheet';link.href=href;link.dataset.ddliWidgetPreview='';document.head.append(link);
}
