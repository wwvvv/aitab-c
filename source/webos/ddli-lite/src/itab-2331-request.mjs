import { createHash } from 'node:crypto';
export const requestModulePath = '/chunks/baseRequest-mqkMfu3t.js';
const expectedHash = '920d2f5901ddaa100b05df19f4aeb702e152496816ef9d8b4a7a8a43ad27e1c0';
// Preserve the native module's export contract. Never inherit upstream tokens,
// signatures, device fingerprints, or credentials in query strings.
export function adaptItabRequestModule(bytes) {
  if (createHash('sha256').update(bytes).digest('hex') !== expectedHash) throw Error('ITAB_REQUEST_MODULE_CHANGED');
  return Buffer.from(`import {a as axios} from './vendor-axios-DPPXISNf.js';
import {nativeBridge} from '/ddli.cn/native-bridge.mjs';
const client = axios.create({baseURL:location.origin,timeout:15000});
client.interceptors.request.use(config => {
  const url = new URL(config.url, location.origin);
  if (url.origin !== location.origin || url.username || url.password) throw Error('DDLI_SAME_ORIGIN_REQUIRED');
  if (nativeBridge.handles(url.pathname)) {
    if (url.search) throw Error('DDLI_ACCOUNT_QUERY_REJECTED');
    const input = config.params || (typeof config.data === 'string' ? JSON.parse(config.data) : config.data) || {};
    config.params = undefined; config.data = undefined;
    config.adapter = async () => ({data:await nativeBridge.request(url.pathname,input),status:200,statusText:'OK',headers:{},config});
  }
  config.baseURL = location.origin;
  config.url = url.pathname + url.search;
  for (const key of ['token','signaturekey','fp','authorization']) {
    if (typeof config.headers.delete === 'function') config.headers.delete(key);
    else delete config.headers[key];
  }
  return config;
});
client.interceptors.response.use(response => {
  const body = response.data;
  if (body && Number(body.code) >= 400) return Promise.reject(new Error(body.msg || 'Request rejected'));
  return body;
});
export {client as b};
`);
}

