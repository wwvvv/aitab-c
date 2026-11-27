import {identityGuard} from './identity-guard.mjs';
import {createIdentityApi} from './identity-api.mjs';

import {createApiClient} from './api-client.mjs';

const {platform,getPublicApi}=createApiClient();
const itemPath=id=>'/me/apps/'+encodeURIComponent(id);
async function session(){
  let value;
  try{value=await createIdentityApi().session();}
  catch(error){if(error.status!==401)throw error;value=null;}
  identityGuard.check(value?.user??null);
  return value;
}
export const getCenterSession=async()=>(await session())?.user??null;

async function verify(before){
  const after=await session();
  if(before?.user.userId!==after?.user.userId||before?.csrfToken!==after?.csrfToken)
    throw Error('登录状态已变化，请重试');
}
export async function loadLibrary(){
  const before=await session();
  if(!before)return {user:null,items:[]};
  const data=await platform('/me/apps');
  await verify(before);
  if(!Array.isArray(data?.items))throw Error('应用库响应不完整');
  return {user:before.user,items:data.items};
}
export async function getDetail(appId){
  const before=await session(),path='/catalog/apps/'+encodeURIComponent(appId);
  const detail=await (before?platform(path):getPublicApi(path));
  await verify(before);
  if(detail?.appId!==appId)throw Error('应用详情响应不完整');
  return detail;
}
async function mutate(path,method,input,expectedUserId){
  const before=await session();
  if(!before)throw Object.assign(Error('请先登录'),{status:401});
  if(before.user.userId!==expectedUserId)throw Error('账号已切换，请刷新后重试');
  const data=await platform(path,{method,input,csrfToken:before.csrfToken});
  await verify(before);
  return data;
}
export const acquireApp=(id,owner)=>mutate(itemPath(id),'POST',{},owner);
export const favoriteApp=(id,value,owner)=>mutate(itemPath(id)+'/favorite','POST',{value},owner);
export const rateApp=(id,rating,owner)=>mutate(itemPath(id)+'/rating','POST',{rating},owner);
export const unrateApp=(id,owner)=>mutate(itemPath(id)+'/rating','DELETE',undefined,owner);
export function ensureWidgetPreviewStyles(){
  const href='/assets/widget-icon-item-Qu36cq7q.css';
  if(document.querySelector('link[data-ddli-widget-preview]'))return;
  const link=document.createElement('link');link.rel='stylesheet';link.href=href;link.dataset.ddliWidgetPreview='';document.head.append(link);
}
