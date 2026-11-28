// Same-origin browser transport for the platform API. One place owns the
// fetch policy: no caching, no redirects, JSON parsing, and anonymous
// credentials for public reads under the /api/v1 prefix.
const PUBLIC_API_PREFIX = '/api/v1';

export function createApiClient({fetchImpl} = {}) {
  async function request(path, {method = 'GET', headers, body, credentials = 'same-origin', afterFetch, afterParse} = {}) {
    const response = await (fetchImpl ?? globalThis.fetch)(path, {
      method,
      headers,
      credentials,
      cache: 'no-store',
      redirect: 'error',
      ...(body === undefined ? {} : {body}),
    });
    afterFetch?.();
    const payload = await response.json();
    afterParse?.();
    return {response, payload};
  }
  async function platform(relativePath,{method='GET',input,csrfToken,credentials='same-origin'}={}) {
    const suffix=relativePath.startsWith('/')?relativePath:'/'+relativePath;
    const headers={Accept:'application/json'};
    if(method!=='GET'){
      if(!csrfToken)throw Object.assign(Error('请先登录'),{status:401});
      headers['X-CSRF-Token']=csrfToken;
      headers['Content-Type']='application/json';
    }
    const {response,payload}=await request(PUBLIC_API_PREFIX+suffix,{
      method,headers,credentials,body:input===undefined?undefined:JSON.stringify(input),
    });
    if (!response.ok) {
      throw Object.assign(new Error(payload?.error?.message || payload?.msg || '请求失败'), {
        status: response.status,
        code: payload?.error?.code,
        data: payload?.error ?? payload?.data,
      });
    }
    return payload?.data;
  }
  const getPublicApi=path=>platform(path,{credentials:'omit'});
  return {request,getPublicApi,platform};
}

export const {getPublicApi} = createApiClient();
