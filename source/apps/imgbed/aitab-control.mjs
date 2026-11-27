import { getDatabase } from './functions/utils/databaseAdapter.js';
import { getUploadConfig } from './functions/api/manage/sysConfig/upload.js';
import { getPageConfig } from './functions/api/manage/sysConfig/page.js';
import { getOthersConfig } from './functions/api/manage/sysConfig/others.js';
import { listFiles, listDirectories, removeFiles, fileActions } from './aitab-files.mjs';
import { createS3Client } from './functions/utils/storage/s3Client.js';
import { HeadBucketCommand } from '@aws-sdk/client-s3';

const SETTINGS = 'manage@sysConfig@upload';
const f = (key, label, kind = 'text', required = false) => ({ key, label, kind, ...(required ? { required: true } : {}) });
export const channelTypes = [
  { type: 'telegram', label: 'Telegram', fields: [f('botToken','Bot Token','secret',true),f('chatId','Chat ID','text',true),f('proxyUrl','代理域名')] },
  { type: 'discord', label: 'Discord', fields: [f('botToken','Bot Token','secret',true),f('channelId','Channel ID','text',true),f('proxyUrl','代理域名'),f('isNitro','Nitro','boolean')] },
  { type: 'huggingface', label: 'Hugging Face', fields: [f('token','Token','secret',true),f('repo','数据集仓库','text',true),f('isPrivate','私有仓库','boolean')] },
  { type: 's3', label: 'S3', fields: [f('endpoint','Endpoint','text',true),f('region','Region','text',true),f('bucketName','Bucket','text',true),f('accessKeyId','Access Key ID','secret',true),f('secretAccessKey','Secret Access Key','secret',true),f('pathStyle','Path Style','boolean'),f('cdnDomain','CDN 域名'),f('userAgent','User-Agent')] },
  { type: 'webdav', label: 'WebDAV', fields: [f('baseUrl','服务地址','text',true),f('username','用户名','secret'),f('password','密码','secret'),f('headers','自定义请求头 JSON','secret'),f('publicUrl','公开地址'),f('createDirectory','创建目录','boolean')] },
  { type: 'cfr2', label: 'Cloudflare R2', fields: [f('publicUrl','公开地址')] },
];
const providerNames = { telegram:'TelegramNew', discord:'Discord', huggingface:'HuggingFace', s3:'S3', webdav:'WebDAV', cfr2:'CloudflareR2' };
const response = (status, data) => new Response(JSON.stringify(status === 200 ? { code: 200, data } : { code: status, msg: data }), { status, headers: { 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store' } });
class ApiError extends Error { constructor(status, message) { super(message); this.status = status; } }
const bad = (message = '请求参数无效') => { throw new ApiError(400, message); };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const keyOf = (type, name) => `${type}:${name}`;
const validName = name => typeof name === 'string' && name.length > 0 && name.length <= 100 && name.trim() === name && !/[\x00-\x1f\x7f:]/.test(name);
const descriptor = type => channelTypes.find(item => item.type === type);

async function readBody(request) {
  const length = request.headers.get('content-length');
  if (length && (!/^\d+$/.test(length) || Number(length) > 32768)) bad('请求过大');
  if (!request.body) bad();
  const reader = request.body.getReader(); let size = 0; const chunks = [];
  while (true) { const {value, done} = await reader.read(); if (done) break; size += value.length; if (size > 32768) { await reader.cancel(); bad('请求过大'); } chunks.push(value); }
  const bytes = new Uint8Array(size); let offset = 0; for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  let body; try { body = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(bytes)); } catch { bad(); }
  if (!object(body)) bad(); return body;
}
function only(obj, keys) { if (!object(obj) || Object.keys(obj).some(k => !keys.includes(k))) bad(); }
async function revision(raw) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw === null ? '\u0000' : '\u0001' + raw));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('');
}
async function rawSettings(env) {
  const row = await env.img_d1.prepare('SELECT value FROM settings WHERE key = ?').bind(SETTINGS).first();
  const raw = row ? row.value : null; const parsed = raw === null ? {} : JSON.parse(raw);
  if (!object(parsed)) throw Error('Invalid settings');
  return { raw, parsed, revision: await revision(raw) };
}
async function service(env, origin, state) {
  const start = Date.now(); state ||= await rawSettings(env);
  const db = getDatabase(env); const config = await getUploadConfig(db, env); const page = await getPageConfig(db, env);
  const values = Object.fromEntries(page.config.map(x => [x.id, x.value]));
  const others = await getOthersConfig(db, env);
  const channels = [];
  for (const spec of channelTypes) for (const channel of config[spec.type]?.channels || []) {
    const fields = {}; const configuredSecrets = [];
    for (const field of spec.fields) {
      const value = channel[field.key];
      if (field.kind === 'secret') { if (value && (typeof value !== 'object' || Object.keys(value).length)) configuredSecrets.push(field.key); }
      else if (field.kind === 'boolean') fields[field.key] = Boolean(value);
      else if (['baseUrl','endpoint','publicUrl','cdnDomain','proxyUrl'].includes(field.key) && typeof value === 'string' && /(?:@|[?#])/.test(value)) fields[field.key] = '';
      else fields[field.key] = typeof value === 'string' ? value : '';
    }
    channels.push({key:keyOf(spec.type,channel.name),type:spec.type,name:channel.name,enabled:channel.enabled !== false,fixed:channel.fixed === true || channel.savePath === 'environment variable',fields,configuredSecrets});
  }
  return { origin, connected:true, checkedAt:new Date().toISOString(), latencyMs:Date.now()-start, revision:state.revision, defaultChannel:values.defaultUploadChannel || 'telegram', defaultChannelName:values.defaultChannelName || '', channels, channelTypes, features:{publicBrowse:others.publicBrowse.enabled,randomImage:others.randomImageAPI.enabled,webdav:others.webDAV.enabled,telemetry:others.telemetry.enabled} };
}
async function save(env, state, next, guard) {
  let result;
  const value = JSON.stringify(next);
  if (state.raw === null) {
    result = await env.img_d1.prepare('INSERT INTO settings (key,value,category) SELECT ?,?,? WHERE NOT EXISTS (SELECT 1 FROM settings WHERE key = ?)' + (guard ? ' AND NOT EXISTS (SELECT 1 FROM files WHERE channel = ? AND (channel_name = ? OR channel_name IS NULL OR channel_name = \'\'))' : '') + ' RETURNING key').bind(SETTINGS,value,'sysConfig',SETTINGS,...(guard || [])).all();
  } else {
    result = await env.img_d1.prepare('UPDATE settings SET value = ? WHERE key = ? AND value = ?' + (guard ? ' AND NOT EXISTS (SELECT 1 FROM files WHERE channel = ? AND (channel_name = ? OR channel_name IS NULL OR channel_name = \'\'))' : '') + ' RETURNING key').bind(value,SETTINGS,state.raw,...(guard || [])).all();
  }
  if (result.results?.length !== 1) throw new ApiError(409,'配置已变更或渠道正在使用，请刷新');
}
function getSaved(config, key) {
  for (const spec of channelTypes) for (const item of config[spec.type]?.channels || []) if (keyOf(spec.type,item.name) === key) return {spec,item};
  throw new ApiError(404,'渠道不存在');
}
function isDefault(dto, type, name) { return dto.defaultChannel === type && (!dto.defaultChannelName || dto.defaultChannelName === name); }
function isFixed(item) { return item.fixed === true || item.savePath === 'environment variable'; }
async function mutate(request, env, origin) {
  const body = await readBody(request); const deleting = request.method === 'DELETE';
  only(body, deleting ? ['expectedRevision','key'] : ['expectedRevision','originalKey','type','name','enabled','fields','secrets','clearSecrets']);
  if (typeof body.expectedRevision !== 'string') bad();
  const state = await rawSettings(env); if (body.expectedRevision !== state.revision) throw new ApiError(409,'配置已变更，请刷新');
  const config = await getUploadConfig(getDatabase(env),env); const dto = await service(env,origin,state);
  const originalKey = deleting ? body.key : body.originalKey;
  if (originalKey !== undefined && typeof originalKey !== 'string') bad();
  const old = originalKey ? getSaved(config,originalKey) : null;
  if (deleting && !old) bad();
  if (old && isFixed(old.item)) throw new ApiError(409,'环境变量渠道不可修改');
  if (old && isDefault(dto,old.spec.type,old.item.name) && (deleting || body.type !== old.spec.type || body.name !== old.item.name)) throw new ApiError(409,'默认渠道不可删除或重命名');
  if (deleting) {
    const list = state.parsed[old.spec.type]?.channels; if (!Array.isArray(list)) throw new ApiError(409,'渠道配置不可修改');
    state.parsed[old.spec.type].channels = list.filter(x => x.name !== old.item.name || x.savePath === 'environment variable');
    await save(env,state,state.parsed,[providerNames[old.spec.type],old.item.name]); return service(env,origin);
  }
  const spec = descriptor(body.type); if (!spec || !validName(body.name) || typeof body.enabled !== 'boolean' || !object(body.fields) || !object(body.secrets) || (body.clearSecrets !== undefined && !Array.isArray(body.clearSecrets))) bad();
  if (old && old.spec.type !== body.type) bad('不能更改渠道类型');
  const fields = spec.fields.filter(x => x.kind !== 'secret'); const secrets = spec.fields.filter(x => x.kind === 'secret');
  only(body.fields, fields.map(x => x.key)); only(body.secrets, secrets.map(x => x.key));
  const clear = body.clearSecrets || []; if (clear.some(x => typeof x !== 'string' || !secrets.some(y => y.key === x)) || new Set(clear).size !== clear.length) bad();
  if ((config[spec.type]?.channels || []).some(x => x.name === body.name && (!old || x.name !== old.item.name))) throw new ApiError(409,'渠道名称已存在');
  const list = state.parsed[spec.type]?.channels || []; if (!Array.isArray(list)) throw Error('Invalid channels');
  const previous = old ? list.find(x => x.name === old.item.name && x.savePath !== 'environment variable') : null;
  if (old && !previous) throw new ApiError(409,'渠道配置不可修改');
  const item = {...(previous || {}), name:body.name, type:body.type, enabled:body.enabled};
  for (const field of fields) if (Object.hasOwn(body.fields,field.key)) {
    const value = body.fields[field.key]; if (field.kind === 'boolean' ? typeof value !== 'boolean' : typeof value !== 'string' || value.length > 2048 || /[\x00-\x1f\x7f]/.test(value)) bad(); item[field.key] = value;
  }
  for (const field of secrets) {
    const value = body.secrets[field.key]; if (value !== undefined && (typeof value !== 'string' || value.length > 8192 || /[\x00-\x1f\x7f]/.test(value))) bad();
    if (clear.includes(field.key) && value) bad();
    if (clear.includes(field.key)) delete item[field.key];
    else if (value) { if (field.key === 'headers') { let headers; try { headers = JSON.parse(value); } catch { bad(); } if (!object(headers) || Object.entries(headers).some(([k,v]) => !/^[!#$%&'*+.^_`|~\w-]+$/.test(k) || typeof v !== 'string' || /[\r\n]/.test(v))) bad(); item.headers = headers; } else item[field.key] = value; }
  }
  for (const field of spec.fields) if (field.required && !item[field.key]) bad('缺少必填配置');
  if (spec.type === 'cfr2' && !env.img_r2) throw new ApiError(422,'未绑定 R2 存储桶');
  for (const field of ['baseUrl','endpoint','publicUrl','cdnDomain','proxyUrl']) {
    if (Object.hasOwn(body.fields,field) && item[field]) {
      try { safeUrl(item[field],field === 'proxyUrl' || field === 'cdnDomain' && !item[field].includes('://')); }
      catch { bad('服务地址必须为公共 HTTPS 地址'); }
    }
  }
  if (old && old.item.name !== body.name) {
    const used = await env.img_d1.prepare("SELECT 1 AS found FROM files WHERE channel = ? AND (channel_name = ? OR channel_name IS NULL OR channel_name = '') LIMIT 1").bind(providerNames[spec.type],old.item.name).first();
    if (used) throw new ApiError(409,'渠道正在使用，不可重命名');
  }
  if (!state.parsed[spec.type]) state.parsed[spec.type] = {}; state.parsed[spec.type].channels = old ? list.map(x => x === previous ? item : x) : [...list,item];
  await save(env,state,state.parsed,old && old.item.name !== body.name ? [providerNames[spec.type],old.item.name] : null); return service(env,origin);
}

// Fetch never follows redirects: credentials must not be forwarded to another origin.
function safeUrl(input, proxy = false) {
  if (typeof input !== 'string' || !input || input.length > 2048) throw Error('Invalid endpoint');
  const url = new URL(proxy ? `https://${input}` : input);
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
      !host.includes('.') || host.includes(':') || /^[\d.]+$/.test(host) ||
      /(^|\.)(localhost|local|internal|lan|home|test|invalid)$/.test(host) ||
      (proxy && (url.pathname !== '/' || url.port))) throw Error('Unsafe endpoint');
  return url;
}
async function providerCheck(type, item, env) {
  if (type === 'cfr2') {
    if (!env.img_r2 || typeof env.img_r2.list !== 'function') throw Error('R2 unavailable');
    await env.img_r2.list({limit:1}); return;
  }
  let url, options = {redirect:'manual', signal:AbortSignal.timeout(10000)};
  if (type === 'telegram') {
    const base = item.proxyUrl ? safeUrl(item.proxyUrl,true).origin : 'https://api.telegram.org';
    if (!item.botToken || !item.chatId) throw Error('Missing config');
    url = `${base}/bot${encodeURIComponent(item.botToken)}/getChat?chat_id=${encodeURIComponent(item.chatId)}`;
  } else if (type === 'discord') {
    if (!item.botToken || !/^\d+$/.test(String(item.channelId || ''))) throw Error('Missing config');
    // Upstream DiscordAPI uses the official endpoint, not the saved proxy field.
    url = `https://discord.com/api/v10/channels/${item.channelId}`;
    options.headers = {Authorization:`Bot ${item.botToken}`};
  } else if (type === 'huggingface') {
    if (!item.token || !/^[\w.-]+\/[\w.-]+$/.test(item.repo || '')) throw Error('Missing config');
    url = `https://huggingface.co/api/datasets/${item.repo.split('/').map(encodeURIComponent).join('/')}`;
    options.headers = {Authorization:`Bearer ${item.token}`};
  } else if (type === 'webdav') {
    url = safeUrl(item.baseUrl).href;
    const headers = new Headers(item.headers || {});
    if ((item.username || item.password) && !headers.has('Authorization')) headers.set('Authorization',`Basic ${btoa(unescape(encodeURIComponent(`${item.username || ''}:${item.password || ''}`)))}`);
    headers.set('Depth','0'); options.method = 'PROPFIND'; options.headers = headers;
  } else if (type === 's3') {
    const endpoint = safeUrl(item.endpoint);
    if (!item.accessKeyId || !item.secretAccessKey || !item.bucketName) throw Error('Missing config');
    const requestHandler = {handle: async request => {
      const host = request.hostname.toLowerCase();
      if (host !== endpoint.hostname && !host.endsWith(`.${endpoint.hostname}`)) throw Error('Invalid endpoint');
      const target = new URL(`${request.protocol}//${host}${request.port ? `:${request.port}` : ''}${request.path}`);
      for (const [key,value] of Object.entries(request.query || {})) for (const v of Array.isArray(value) ? value : [value]) target.searchParams.append(key,v ?? '');
      const result = await fetch(target, {method:request.method,headers:request.headers,redirect:'manual',signal:AbortSignal.timeout(10000)});
      return {response:{statusCode:result.status,headers:Object.fromEntries(result.headers),body:result.body}};
    }};
    const client = createS3Client(item,{requestHandler,maxAttempts:1});
    try { await client.send(new HeadBucketCommand({Bucket:item.bucketName})); } finally { client.destroy(); }
    return;
  } else throw Error('Unsupported provider');
  const result = await fetch(url,options);
  if (!result.ok) throw Error('Provider failed');
  if (type === 'telegram') { const data = await result.json(); if (data.ok !== true) throw Error('Provider failed'); }
}
async function check(request, env) {
  const body = await readBody(request); only(body,['key']);
  if (body.key !== undefined && (typeof body.key !== 'string' || !body.key)) bad();
  const start = Date.now(); let ok = false;
  if (body.key) {
    const config = await getUploadConfig(getDatabase(env),env); const channel = getSaved(config,body.key);
    try { await providerCheck(channel.spec.type,channel.item,env); ok = true; } catch { /* Never expose provider errors. */ }
  } else {
    try { await env.img_d1.prepare('SELECT 1 AS ready').bind().first(); ok = true; } catch { /* reported as a failed readiness check */ }
  }
  return {ok,checkedAt:new Date().toISOString(),latencyMs:Date.now()-start,checks:[{name:body.key ? '渠道连接' : '数据库连接',ok,message:ok ? (body.key ? '连接成功，未验证上传' : '连接成功') : '连接失败'}]};
}
export async function handleAitabControl(request, env) {
  const token = env.AITAB_CONTROL_TOKEN;
  const auth = request.headers.get('Authorization') || '';
  if (typeof token !== 'string' || token.trim().length < 16) return response(503,'服务不可用');
  const expected = `Bearer ${token}`; let difference = auth.length ^ expected.length;
  for (let i = 0; i < Math.max(auth.length,expected.length); i++) difference |= (auth.charCodeAt(i) || 0) ^ (expected.charCodeAt(i) || 0);
  if (difference) return response(401,'未授权');
  try {
    if (!env.img_d1 || typeof env.img_d1.prepare !== 'function' || env.img_url) throw Error('D1 required');
    const url = new URL(request.url); const path = url.pathname.slice('/api/aitab'.length); let data;
    if (path === '/service' && request.method === 'GET') data = await service(env,url.origin);
    else if (path === '/channels' && (request.method === 'POST' || request.method === 'DELETE')) data = await mutate(request,env,url.origin);
    else if (path === '/check' && request.method === 'POST') data = await check(request,env);
    else if (path === '/files' && request.method === 'GET') data = await listFiles(url,env,bad);
    else if (path === '/directories' && request.method === 'GET') data = await listDirectories(env);
    else if (path === '/files' && request.method === 'DELETE') data = await removeFiles(request,env,url.origin,readBody,only,bad);
    else if (path === '/file-actions' && request.method === 'POST') data = await fileActions(request,env,url.origin,readBody,only,bad);
    else return response(404,'接口不存在');
    return response(200,data);
  } catch (error) { return response(error instanceof ApiError ? error.status : 503,error instanceof ApiError ? error.message : '服务不可用'); }
}
