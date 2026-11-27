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
  async function getPublicApi(relativePath) {
    const suffix = relativePath.startsWith('/') ? relativePath : '/' + relativePath;
    const {response, payload} = await request(PUBLIC_API_PREFIX + suffix, {
      headers: {Accept: 'application/json'},
      credentials: 'omit',
    });
    if (!response.ok) {
      throw Object.assign(new Error(payload?.error?.message || payload?.msg || '请求失败'), {
        status: response.status,
        data: payload?.error ?? payload?.data,
      });
    }
    return payload?.data;
  }
  return {request, getPublicApi};
}

export const {getPublicApi} = createApiClient();
