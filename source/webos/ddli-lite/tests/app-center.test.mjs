import test from 'node:test';
import assert from 'node:assert/strict';
import {appCenterCatalog} from '../src/app-center-catalog.mjs';
import {collectAppCenterIds, getAppCenterApp, resolveAppCenterTarget, createAppCenterDesktopItem, findAppCenterWidget} from '../src/app-center-contract.mjs';
import {readFile} from 'node:fs/promises';
import {isAvailableWidget} from '../src/app-center-listing.mjs';

test('desktop and standalone frame renderers fail closed and protect permitted frames', async () => {
  const stub="const h=(tag,props,children)=>({tag,props,children});";
  const appSource=await readFile(new URL('../src/browser/app-center-app-content.mjs',import.meta.url),'utf8');
  const app=await import('data:text/javascript;base64,'+Buffer.from(appSource.replace(/^import \{W as h\}.*?;\n/,stub+'\n')).toString('base64'));
  const retired=app.default.render.call({headerHeight:0,row:{config:{appId:'web-a',url:'https://example.test/'}}});
  assert.equal(retired.tag,'div');
  assert.doesNotMatch(JSON.stringify(retired),/iframe|https?:\/\//i);

  const source=await readFile(new URL('../src/browser/restored-tool-frame.mjs',import.meta.url),'utf8');
  const policyUrl=new URL('../src/external-iframe-components.mjs',import.meta.url).href;
  
  const code=source.replace(/^import \{W as h\}.*?;\n/,stub+'\n').replace(/^import \{(?:createIdentityApi|createApiClient|zipStorage)\}.*?;\n/gm,'').replace("'/ddli.cn/external-iframe-components.mjs'",JSON.stringify(policyUrl)).replace('export default {','const createIdentityApi=()=>({});const createApiClient=()=>({});const zipStorage=()=>{};\nexport default {');
  const module=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
  for(const iframeSrc of ['https://example.test/','//example.test/','/\\example.test/','/\t/example.test/']){
    const rendered=module.default.render.call({component:'custom',iframeSrc});
    assert.equal(rendered.tag,'div');
    assert.equal(rendered.children,'应用失效');
    assert.doesNotMatch(JSON.stringify(rendered),/iframe|https?:\/\//i);
  }
  const local=module.default.render.call({component:'reader',iframeSrc:'/lightread/'});
  assert.equal(local.tag,'iframe');
  assert.equal(local.props.src,'/lightread/');
  assert.equal(local.props.referrerpolicy,'same-origin');
  const zip=module.default.render.call({row:{zipAppId:'public-app-id',iframeSrc:'https://evil.example/'},zip:{state:'ready',src:'https://runtime.example/app/1.2.3/',token:'frame-token'}});
  assert.equal(zip.tag,'iframe');
  assert.equal(zip.props.src,'https://runtime.example/app/1.2.3/');
  assert.equal(zip.props.sandbox,'allow-scripts');

  const externalCode=source.replace(/^import \{W as h\}.*?;\n/,stub+'\n')
    .replace(/^import \{(?:createIdentityApi|createApiClient|zipStorage)\}.*?;\n/gm,'')
    .replace(/^import \{resolveAppFrame\}.*?;\r?\n/m,"const resolveAppFrame=()=>({kind:'external',src:'https://allowed.example/'});\n")
    .replace('export default {','const createIdentityApi=()=>({});const createApiClient=()=>({});const zipStorage=()=>{};\nexport default {');
  const externalModule=await import('data:text/javascript;base64,'+Buffer.from(externalCode).toString('base64'));
  const external=externalModule.default.render.call({component:'custom'});
  assert.equal(external.props.sandbox,'allow-scripts allow-forms');
  assert.equal(external.props.referrerpolicy,'no-referrer');
});

test('installed IDs span groups and nested folders and disappear after the last instance is deleted', () => {
  const app = appCenterCatalog.find(entry => entry.is_live !== false);
  const item = () => ({component: 'appcenterapp', config: {appId: app.id}});
  const first = item();
  const second = item();
  const nested = {type: 'folder', children: [{type: 'folder', children: [second]}]};
  const groups = [
    {children: [first, {component: 'other', config: {appId: 'not-an-app'}}]},
    {children: [nested]},
    {children: null}
  ];
  assert.deepEqual(collectAppCenterIds(groups), new Set([app.id]));
  groups[0].children.shift();
  assert.deepEqual(collectAppCenterIds(groups), new Set([app.id]));
  nested.children[0].children.pop();
  assert.deepEqual(collectAppCenterIds(groups), new Set());
  assert.deepEqual(collectAppCenterIds(null), new Set());
});

test('historical web entries cannot be launched or newly added', () => {
  const app = appCenterCatalog.find(entry => entry.is_live !== false);
  assert.equal(resolveAppCenterTarget(null,appCenterCatalog), null);
  assert.equal(resolveAppCenterTarget({config: {}},appCenterCatalog), null);
  assert.equal(resolveAppCenterTarget({config: {appId: 'unknown-app'}},appCenterCatalog), null);
  assert.equal(getAppCenterApp('unknown-app',appCenterCatalog), null);
  const row={url: 'https://example.invalid/', name: 'forged', config: {appId: app.id, url: 'https://example.invalid/'}};
  assert.equal(resolveAppCenterTarget(row,appCenterCatalog), null);
  const changed={...app,url:'https://new.example/'};
  assert.equal(resolveAppCenterTarget(row,[changed]),null);
  assert.equal(resolveAppCenterTarget(row,[]),null);
  assert.equal(resolveAppCenterTarget(row,[{...app,is_live:false}]),null);
  assert.throws(()=>createAppCenterDesktopItem(app.id,[changed]),/APP_CENTER_APP_UNAVAILABLE/);
  assert.throws(()=>createAppCenterDesktopItem(app.id,[]),/APP_CENTER_APP_UNAVAILABLE/);
});

test('opening prefers the saved instance in the active group, including nested folders', () => {
  const first = {id:'first',component:'todo',config:{list:['other group']}};
  const current = {id:'current',component:'todo',config:{list:['saved task']}};
  const groups = [{id:1,children:[first]},{id:2,children:[{type:'folder',children:[current]}]}];
  const before = JSON.stringify(groups);
  assert.equal(findAppCenterWidget(groups,'todo','2'),current);
  assert.equal(findAppCenterWidget(groups,'todo',1),first);
  assert.equal(findAppCenterWidget(groups,'todo','missing-group'),first);
  assert.equal(findAppCenterWidget(groups,'notes',2),null);
  assert.equal(JSON.stringify(groups),before);
});

test('opening does not invent a desktop instance or revive a historical web app', () => {
  assert.equal(findAppCenterWidget(null,'todo',1),null);
  assert.equal(findAppCenterWidget([{id:1,children:[null,{children:null}]}],'todo',1),null);
  assert.equal(findAppCenterWidget([{children:[{component:'appcenterapp'}]}],'appcenterapp',1),null);
});

test('native launch preserves the saved row and reports missing or unavailable instances', async () => {
  const saved = {id:'saved',component:'todo',config:{list:['saved task']}};
  const groups = [{id:1,children:[saved]}], warnings = [], opened = [];
  const source = (await readFile(new URL('../src/browser/app-center-host.mjs',import.meta.url),'utf8'))
    .replace(/^import .*;\n/gm,'').replace(/^export \{useNavConfig\};\n/m,'').replace(/^export /gm,'');
  const load = new Function('deps',`const {useNavConfig,activeGroupId,appWindows,elementPlus,findAppCenterWidget,isAvailableWidget,addToDesk,appCenterCatalogState}=deps;${source};return openAppCenterWidget;`);
  const open = load({
    useNavConfig:()=>({value:groups}),activeGroupId:{value:1},
    appCenterCatalogState:{widgets:[{component:'todo'}]},
    appWindows:{setDialogApp:row=>opened.push(row)},
    elementPlus:{ElMessage:{warning:text=>warnings.push(text)}},
    findAppCenterWidget,isAvailableWidget,
    addToDesk:()=>assert.fail('Opening must not add an icon'),
  });
  const before = JSON.stringify(groups);
  assert.equal(open({component:'todo',config:{list:[]}}),true);
  assert.equal(opened[0],saved);
  assert.equal(JSON.stringify(groups),before);
  assert.equal(open({component:'notes'}),false);
  assert.match(warnings.pop(),/重新添加/);
  assert.equal(open({component:'todo',iframeSrc:'https://example.invalid/'}),false);
  assert.equal(warnings.pop(),'应用失效');
  saved.iframeSrc='https://example.invalid/';
  assert.equal(open({component:'todo'}),false);
  assert.equal(warnings.pop(),'应用失效');
  assert.equal(opened.length,1);
});
