import {computed,ref} from 'vue';
import {RequestClient} from '@vben/request';
import {apiError} from '@aitab/ui';
export type Session={actor:{id:string;username:string;roles:string[]};csrfToken:string;roles:string[]};
export const session=ref<Session|null>(null);
const client=new RequestClient({baseURL:'/open/api/v1',withCredentials:true});
export const hasRole=(...roles:string[])=>roles.some(role=>session.value?.actor.roles.includes(role));
export const canReview=computed(()=>hasRole('platform_admin','app_reviewer'));
export const canPublish=computed(()=>hasRole('platform_admin','operations'));
export async function api<T>(path:string,method='GET',body?:unknown):Promise<T>{
 try{
  const response=await client.request<{data:{data:T}}>(path,{method:method as 'GET'|'POST'|'DELETE',data:body,headers:method==='GET'?{}:{'X-CSRF-Token':session.value?.csrfToken??''}});
  return response.data.data;
 } catch(e){throw apiError(e);}
}
