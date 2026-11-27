import {createGuestReader} from './reader-guest.mjs';
import {createIdentityApi} from '../identity-api.mjs';
// Bind each open reader to either one account or the independent guest library.
export function createReaderApi({fetchImpl=globalThis.fetch,guest=createGuestReader()}={}){
 let csrf='',owner,user=null,invalid=false;
 const identityApi=createIdentityApi({fetchImpl});
 const changed=()=>Object.assign(Error('账号已变化，请关闭后重新打开阅读组件。'),{status:409,code:'READER_IDENTITY_CHANGED'});
 async function session(){
  if(invalid)throw changed();
  let next=null,nextCsrf='';
  try{const value=await identityApi.session();next=value.user;nextCsrf=value.csrfToken;}
  catch(error){if(error?.status!==401)throw Error(error?.message||'登录状态读取失败');}
  const nextOwner=next?.userId||'guest';
  if(owner!==undefined&&owner!==nextOwner){invalid=true;csrf='';user=null;throw changed();}
  owner=nextOwner;csrf=nextCsrf;user=next;return user;
 }
 async function request(path,method='GET',body,{raw=false,keepalive=false}={}){
  const headers={'X-Dtab-Client':'newtab-v1'};
  if(method!=='GET')headers['X-Dtab-CSRF']=csrf;
  if(body!==undefined&&!(body instanceof FormData)){headers['Content-Type']='application/json';body=JSON.stringify(body);}
  const response=await fetchImpl('/dtab/reader/books'+path,{method,headers,body,credentials:'same-origin',cache:'no-store',redirect:'error',keepalive});
  if(response.status===401){invalid=true;throw changed();}
  if(raw&&response.ok)return response.arrayBuffer();
  const json=await response.json();if(!response.ok||json.code!==200)throw Object.assign(Error(json.msg||'阅读请求失败'),{status:response.status});return json.data;
 }
 const dispatch=async(local,remote)=>{await session();return owner==='guest'?local():remote();};
 return {session,get userId(){return user?.userId||'';},get isGuest(){return owner==='guest';},
  list:()=>dispatch(()=>guest.list(),()=>request('')),
  file:id=>dispatch(()=>guest.file(id),()=>request('/'+id+'/file','GET',undefined,{raw:true})),
  upload:(file,title,author)=>dispatch(()=>guest.upload(file,title,author),()=>{const form=new FormData();form.append('file',file);form.append('title',title);form.append('author',author||'');return request('','POST',form);}),
  progress:(id,progress,keepalive=false)=>dispatch(()=>guest.progress(id,progress),()=>request('/'+id+'/progress','PUT',progress,{keepalive})),
  remove:id=>dispatch(()=>guest.remove(id),()=>request('/'+id,'DELETE'))
 };
}
