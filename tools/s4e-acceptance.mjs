import assert from 'node:assert/strict';

// Exercise the local gateway, not a mock router. Redirects would mask an old
// endpoint still sending users to a login page or a legacy client bundle.
const origin=process.env.AITAB_WORKERS_ORIGIN||'http://127.0.0.1:18287';
const base=new URL(origin);
assert.ok(base.origin===origin&&base.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(base.hostname),'本地验收仅允许回环地址');
async function request(path,method='GET'){
 return fetch(origin+path,{method,redirect:'manual',headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'},signal:AbortSignal.timeout(5000)});
}
for(const path of ['/dtab/auth/session','/dtab/admin/settings','/dtab/desktop','/dtab/sync','/dtab/feedback/challenge','/dtab/gallery','/ddli-ai/v1/models','/ddli-ai/v1/chat/completions']){
 for(const method of ['GET','POST','OPTIONS','DELETE']){
  const response=await request(path,method);
  assert.equal(response.status,404,`${method} ${path}`);
  assert.equal(response.headers.has('set-cookie'),false,path);
 }
}
for(const [path,label] of [['/memora/','相册'],['/lightread/','阅读器'],['/admin/','管理端']]){
 const response=await request(path),html=await response.text();
 assert.equal(response.status,200,path);assert.ok(html.includes(label)&&html.includes('暂不可用'),path);
 assert.doesNotMatch(html,/<script\b/i,path);
 for(const asset of ['index.html','assets/app.js','nested/index.html']){
  const result=await request(path+asset);
  if(asset==='index.html')assert.equal(result.status,200,path+asset);
  else assert.equal(result.status,404,path+asset);
 }
}
const home=await request('/');assert.equal(home.status,200);assert.match(home.headers.get('content-type')||'',/text\/html/);
const bare=await request('/admin');assert.equal(bare.status,308);assert.equal(new URL(bare.headers.get('Location')).pathname,'/admin/');
const catalog=await request('/api/v1/catalog/apps');assert.equal(catalog.status,200);assert.ok(Array.isArray((await catalog.json()).data.items));
const guest=await request('/api/v1/auth/session');assert.equal(guest.status,401);
console.log('PASS: retired routes return 404 across methods; deferred index pages and supported platform APIs are reachable.');
