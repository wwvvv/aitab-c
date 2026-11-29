import {RequestClient} from '@vben/request';
import {apiError} from '@aitab/ui';

const object = (value:unknown):value is Record<string,unknown> => !!value && typeof value==='object';

const client = new RequestClient({baseURL:'/api/v1', adapter:'fetch', fetchOptions:{cache:'no-store',redirect:'error'},withCredentials:true});

export async function platform<T = unknown>(path:string, {method='GET',input,csrfToken}: {method?:string;input?:unknown;csrfToken?:string} = {}):Promise<T> {
  if (method !== 'GET' && !csrfToken) throw Object.assign(new Error('请先登录'), {status:401});
  try {
    const response = await client.request<{data:{data:T}}>(path, {method,data:input,headers:csrfToken?{'X-CSRF-Token':csrfToken}:{}});
    return response.data.data;
  } catch (cause) {
    const response = object(cause) && object(cause.response) ? cause.response : null;
    const payload = response && object(response.data) ? response.data : null;
    const error = payload && object(payload.error) ? payload.error : null;
    throw Object.assign(apiError(cause), {code:error?.code, data:error});
  }
}

export function redirectToDesktopLogin() {
  sessionStorage.setItem('aitab-creator-return', location.pathname + location.search + location.hash);
  location.replace('/?login=creator');
}
