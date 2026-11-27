import test from 'node:test';import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';import vm from 'node:vm';import {spawnSync} from 'node:child_process';
import {adaptItabLinks} from '../src/itab-2331-links.mjs';
import {adaptRestoredToolFrames} from '../src/itab-2331-restored-tool-frames.mjs';
const original=await readFile(new URL('../../../vendor/itab-2.3.31/chunks/urlTo-DyWfY2GI.js',import.meta.url));
function fixture(){
 const source=adaptItabLinks(original).toString(),calls=[];
 const context=vm.createContext({location:{origin:'https://local.example'},ddliExtensionMessageBox:{alert:(...args)=>{calls.push(['notice',...args]);return Promise.resolve();}},t:{},d:{value:{}},s:()=>false,a:()=>'',window:{open:(...args)=>calls.push(['open',...args]),chrome:{tabs:{create:arg=>calls.push(['extension',arg])}}},r:(...args)=>calls.push(['component',...args]),__vite__mapDeps:()=>[],e:()=>Promise.resolve({googleAnalytics:()=>{}})});
 const click=vm.runInContext(source.slice(source.indexOf('function m('),source.lastIndexOf('export{'))+';m',context);
 return {click,calls,context};
}
test('extension shortcut retains original rendering but shows explanation without extension API or view changes',()=>{
 for(const url of ['chrome://extensions/','chrome://extensions']){const f=fixture(),item={url,name:'扩展管理',type:'icon',view:2};f.click({},item);assert.equal(item.view,2);assert.equal(f.calls.length,1);assert.equal(f.calls[0][0],'notice');assert.match(f.calls[0][1],/浏览器右上角菜单/);}
});
test('other components, folders and regular links remain unchanged',()=>{
 const f=fixture();f.click({}, {url:'https://example.com',name:'link'});assert.equal(f.calls[0][0],'open');
 f.click({}, {url:'chrome://history/',name:'history'});assert.equal(f.calls[1][0],'notice');
 f.click({}, {component:'notes',name:'notes'});assert.equal(f.calls[2][0],'component');
 const folder={type:'folder',url:'chrome://extensions/'};f.click({},folder);assert.equal(f.context.t.folder,folder);assert.equal(f.calls.length,3);
});
test('legacy iframe icons open as applications rather than navigating to their URL',()=>{
 const f=fixture();
 const row={type:'icon',insetType:'iframe',iframeSrc:'https://unapproved.example/',url:'https://unapproved.example/'};
 f.click({},row);
 assert.equal(f.calls.length,1);
 assert.equal(f.calls[0][0],'component');
 assert.equal(f.calls[0][1],row);
});
test('middle click opens application icons through the dialog, but preserves website navigation',async()=>{
 const path='/chunks/main-Cgoff0cd.js';
 const bytes=await readFile(new URL('../../../vendor/itab-2.3.31'+path,import.meta.url));
 const source=adaptRestoredToolFrames(path,bytes).toString();
 const handler=source.match(/function we\(e,t\)\{[^}]+\}/)?.[0];
 const calls=[];
 const context=vm.createContext({n:(...args)=>calls.push(args),window:{open:(...args)=>calls.push(args)}});
 const click=vm.runInContext(handler+';we',context);
 const app={component:'timestamp',url:'https://unapproved.example/'};
 click({button:1},app);
 assert.equal(calls[0][0],'utlTo');
 assert.equal(calls[0][2],app);
 click({button:1},{url:'https://example.test/'});
 assert.deepEqual(calls[1],['https://example.test/','_blank']);
});
test('PPT widget mode fails closed in the common asset adaptation',async()=>{
 const path='/chunks/Content-CUOnoC6D.js';
 const bytes=await readFile(new URL('../../../vendor/itab-2.3.31'+path,import.meta.url));
 const source=adaptRestoredToolFrames(path,bytes).toString();
 assert.doesNotMatch(source,/https:\/\/widget\.itab\.link\/aippt\//);
 assert.match(source,/if\("widget"===R\.value\.pptLoadMode\)return s\(\),f\("div",\{role:"status",style:\{padding:"16px"\}\},"应用失效"\)/);
 assert.match(source,/R\.value\.showAIPPT&&at\.value/);
});
test('default home opens the current origin with the configured target',()=>{
 const f=fixture();f.click({}, {url:'aitab://ddli-home',type:'icon',name:'ddli'});
 assert.deepEqual(f.calls[0],['open','https://local.example/','_self','noopener,noreferrer']);
 f.context.d.value.open={iconBlank:true};f.click({}, {url:'aitab://ddli-home',type:'icon',name:'ddli'});
 assert.deepEqual(f.calls[1],['open','https://local.example/','_blank','noopener,noreferrer']);
});
test('link adapter rejects modified original and emits valid JavaScript',()=>{
 assert.throws(()=>adaptItabLinks(Buffer.from('changed')),/ITAB_LINK_MODULE_CHANGED/);
 assert.equal(spawnSync(process.execPath,['--check','--input-type=module'],{input:adaptItabLinks(original)}).status,0);
});

test('history shortcut explains access without reading or uploading browser history',()=>{
 for(const url of ['chrome://history/','chrome://history']){const f=fixture();f.click({}, {url,type:'icon'});assert.equal(f.calls.length,1);assert.equal(f.calls[0][0],'notice');assert.equal(f.calls[0][2],'历史记录');assert.match(f.calls[0][1],/不会通过此入口读取或上传/);}
});

test('bookmark component and exact browser shortcut show help without mounting privileged component',()=>{
 for(const item of [{component:'bookmarks',type:'icon',view:3},{url:'chrome://bookmarks/',type:'icon',view:3},{url:'chrome://bookmarks',type:'icon',view:3}]){const f=fixture();f.click({},item);assert.equal(item.view,3);assert.equal(f.calls.length,1);assert.equal(f.calls[0][0],'notice');assert.equal(f.calls[0][2],'书签管理');assert.match(f.calls[0][1],/不通过此入口读取、修改或上传/);}
 const f=fixture(),folder={type:'folder',component:'bookmarks'};f.click({},folder);assert.equal(f.context.t.folder,folder);assert.deepEqual(f.calls,[]);
});
