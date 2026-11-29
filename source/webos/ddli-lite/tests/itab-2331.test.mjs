import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { loadItab2331 } from '../src/itab-2331.mjs';
import {frameSources} from '../src/external-iframe-components.mjs';
const root = new URL('../../../../', import.meta.url);
const inventory = JSON.parse(await readFile(new URL('artifacts/itab-2.3.31/original-inventory.json', root), 'utf8'));
const options = { directory:fileURLToPath(new URL('source/vendor/itab-2.3.31', root)), inventory, origin:'http://127.0.0.1:18138' };
test('desktop documents preload their upstream entry and execute only the prepared site bootstrap',async()=>{
  const serve=await loadItab2331(options);
  for(const page of ['newtab','index','app']){
    const original=await readFile(new URL(`source/vendor/itab-2.3.31/${page}.html`,root),'utf8');
    const entry=[...original.matchAll(/<script type="module" crossorigin src="([^"]+)"/g)].at(-1)[1];
    const html=await serve(new Request(`${options.origin}/${page}.html`)).text();
    const scripts=[...html.matchAll(/<script\b[^>]*\btype="module"[^>]*>/g)].map(([tag])=>tag.match(/\bsrc="([^"]+)"/)?.[1]);
    assert.deepEqual(scripts,[`/ddli.cn/start/${page}.mjs`]);
    assert.ok(html.includes(`<link rel="modulepreload" href="${entry}">`));
    const startup=await serve(new Request(options.origin+scripts[0])).text();
    const imports=[...startup.matchAll(/await import\("(\/chunks\/[^"]+)"\)/g)];
    assert.deepEqual(imports.map(m=>m[1]),[entry]);
    const prepare=startup.indexOf('await prepare()');
    assert.ok(prepare>=0&&prepare<imports[0].index);
  }
});
test('real 2.3.31 assets: startup, methods and route isolation', async () => {
  const handle = await loadItab2331(options);
  const get = (p, method='GET') => handle(new Request(options.origin+p,{method}));
  assert.match(await get('/').text(), /ddli\.cn\/start\/newtab.mjs/);
  for(const path of ['/','/app.html','/index.html']){
    const html=await get(path).text();
    assert.ok(html.includes(`<head><meta http-equiv="Content-Security-Policy" content="${["frame-src 'self'",...frameSources()].join(' ')}">`),path);
  }
  const startup=await get('/ddli.cn/start/newtab.mjs').text();
  assert.ok(startup.indexOf('await prepare()') < startup.indexOf('await import('));
  assert.match(startup, /main-Cgoff0cd/);
  const icon=await get('/icon/icon_192.png');assert.equal(icon.status,200);assert.equal(icon.headers.get('content-type'),'image/png');
  assert.equal(get('/chunks/main-Cgoff0cd.js').status,200);
  assert.match(get('/chunks/main-Cgoff0cd.js').headers.get('content-type'), /javascript/);
  for(const [file,paths] of [['sync-c56rjk-T.js',['notes/sync','notes/push']],['user-B9Qd8TFe.js',['config','update']]]){
    const module=await get('/chunks/'+file).text();
    for(const path of paths){
      assert.ok(module.includes(`"/aitab/${path}"`),file);
      assert.ok(!module.includes(`"/itab/${path}"`),file);
    }
  }
  const defaults=await get('/chunks/defaultNavConfig-B7uRQ5vb.js').text();
  assert.match(defaults,/aitab:\/\/setting/);
  assert.doesNotMatch(defaults,/(?<![A-Za-z0-9+.-])itab:\/\//);
  assert.ok(defaults.includes('https://files.itab.link/itab/'));
  assert.equal(await get('/','HEAD').text(),'');
  assert.equal(get('/__ddli/session-client.mjs?version=1').status,404);
  assert.equal(get('/__ddli/session-client.mjs','HEAD').status,404);
  assert.equal(get('/__ddli/session-client.mjs','POST').status,405);
  assert.equal(get('/ddli.cn/probe').status,404);
  assert.equal(get('/__ddli/missing.mjs').status,404);
  assert.equal(handle(new Request('http://evil.invalid/__ddli/session-client.mjs')).status,403);
  for (const p of ['/dtab/auth/login','/api/unknown','/missing','/manifest.json','/_metadata/verified_contents.json']) assert.equal(get(p).status,404);
  assert.equal(get('/','POST').status,405);
  assert.equal(handle(new Request('http://evil.invalid/')).status,403);
});
test('reject changed digest, missing inventory entry and wrong version', async () => {
  for (const mutate of [x => x.files[0].sha256='0'.repeat(64), x => x.files.pop(), x => x.version='2.3.13']) {
    const changed=structuredClone(inventory); mutate(changed);
    await assert.rejects(loadItab2331({...options,inventory:changed}), /ITAB_2331_INPUT_REJECTED/);
  }
});
test('add icon panel adapter refuses missing or ambiguous upstream seams',async()=>{
  const {adaptItabWebsitePanel}=await import('../src/itab-2331-websites.mjs');
  const {adaptItabAddIconPanel}=await import('../src/itab-2331-add-entry.mjs');
  const original=await readFile(new URL('source/vendor/itab-2.3.31/chunks/index-C3xmfr-9.js',root));
  const source=adaptItabWebsitePanel(original).toString();
  const start='components:{WidgetList:{__name:"WidgetList",setup(e){';
  const end=',WebsiteIconList:Sa,CustomAdd:Y}}';
  const tab='{name:"小组件",id:"WidgetList",icon:Ke},';
  assert.throws(()=>adaptItabAddIconPanel(Buffer.from('changed')),/ITAB_ADD_ICON_PANEL_SEAM_CHANGED/);
  for(const seam of [start,end,tab])assert.throws(()=>adaptItabAddIconPanel(Buffer.from(source+seam)),/ITAB_ADD_ICON_PANEL_SEAM_CHANGED/);
  assert.throws(()=>adaptItabAddIconPanel(Buffer.from(source.replace(end,''))),/ITAB_ADD_ICON_PANEL_SEAM_CHANGED/);
});

// Execute the generated module with a fake Axios transport: no network or UI.
test('request adapter is same-origin and strips upstream identity', async () => {
  const { adaptItabRequestModule } = await import('../src/itab-2331-request.mjs');
  const { runInNewContext } = await import('node:vm');
  const bytes = await readFile(new URL('source/vendor/itab-2.3.31/chunks/baseRequest-mqkMfu3t.js',root));
  assert.throws(() => adaptItabRequestModule(Buffer.from('changed')), /ITAB_REQUEST_MODULE_CHANGED/);
  let requestHook, responseHook;
  const client={interceptors:{request:{use:fn=>requestHook=fn},response:{use:fn=>responseHook=fn}}};
  const script=adaptItabRequestModule(bytes).toString().replace(/^import[^\n]+\n/gm,'').replace('export {client as b};','');
  runInNewContext(script, {nativeBridge:{handles:p=>p.startsWith('/user/')},axios:{create:config=>{assert.equal(config.baseURL,options.origin);return client;}},location:{origin:options.origin},URL});
  const request=requestHook({url:'/api/getWeather',headers:{token:'old',signaturekey:'old',fp:'old',authorization:'old'}});
  assert.equal(request.baseURL,options.origin);
  assert.equal(Object.keys(request.headers).length,0);
  assert.throws(()=>requestHook({url:'https://base.itab.link/user/login',headers:{}}),/DDLI_SAME_ORIGIN_REQUIRED/);
  assert.throws(()=>requestHook({url:'/user/login?password=test',headers:{}}),/DDLI_ACCOUNT_QUERY_REJECTED/);
  assert.equal(responseHook({data:{code:200,data:'ok'}}).data,'ok');
  await assert.rejects(responseHook({data:{code:401,msg:'denied'}}),/denied/);
});


test('web-compat reports install reason to suppress extension-only shortcut upgrade modal', async () => {
  const { runInNewContext } = await import('node:vm');
  const script = await readFile(new URL('../src/browser/web-compat.js', import.meta.url), 'utf8');
  const context = { location: { origin: options.origin }, URL, queueMicrotask, structuredClone };
  context.globalThis = context;
  runInNewContext(script, context);
  let callbackReason = null;
  const returned = await context.chrome.runtime.sendMessage({ type: 'getInstallReason' }, r => { callbackReason = r; });
  assert.equal(returned, 'install');
  assert.equal(callbackReason, context.chrome.runtime.OnInstalledReason.INSTALL);
});




