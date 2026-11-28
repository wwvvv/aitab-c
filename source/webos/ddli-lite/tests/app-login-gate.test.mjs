import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {appPolicy,isAppFrameIntent,createGateController,readCookieSession} from '../src/browser/app-login-logic.mjs';
import {adaptRestoredToolFrames} from '../src/itab-2331-restored-tool-frames.mjs';
import {adaptItabDialogHost,adaptItabStandaloneGate} from '../src/itab-2331-window.mjs';

test('catalog policy protects native apps and respects explicit login requirements',()=>{
 const widgets=[{component:'docs',requiresLogin:true},{component:'reader',requiresLogin:false},{component:'clock',requiresLogin:false}];
 assert.equal(appPolicy({},'docs',widgets).kind,'protected');
 assert.equal(appPolicy({},'gallery',[]).kind,'protected');
 for(const id of ['reader','notes','clock'])assert.equal(appPolicy({},id,widgets).kind,'free');
 assert.equal(appPolicy({requiresLogin:true},'reader',widgets).kind,'protected');
 assert.equal(appPolicy({requiresLogin:true},'third',widgets).kind,'protected');
 assert.equal(appPolicy({},'missing',widgets).kind,'unknown');
});
test('cached login exemption cannot override current catalog protection',async()=>{
 let state,lookups=0;
 const gate=createGateController({getApp:()=>({component:'custom',row:{component:'custom',requiresLogin:false}}),
  loadCatalog:async()=>{lookups++;return [{component:'custom',requiresLogin:true}];},
  session:async()=>null,update:value=>{state=value;}});
 gate.start();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(lookups,1);
 assert.equal(state.kind,'guest');
 gate.stop();
});
test('frame intent includes saved sources, iframe icons and source-less legacy components',()=>{
 const legacy=['xiayigejiaqi'];
 assert.equal(isAppFrameIntent({iframeSrc:'https://unknown.example/'},'custom',legacy),true);
 assert.equal(isAppFrameIntent({insetType:'iframe'},'',legacy),true);
 assert.equal(isAppFrameIntent({},'xiayigejiaqi',legacy),true);
 assert.equal(isAppFrameIntent({url:'https://example.test/'},'',legacy),false);
});
test('public zip desktop rows are protected frame intents, never iframe sources',()=>{
 const row={component:'publicZipApp',zipAppId:'public-app-id',iframeSrc:'https://evil.example/'};
 assert.equal(isAppFrameIntent(row,row.component,[]),true);
 assert.equal(appPolicy(row,row.component,[]).kind,'protected');
});
test('unapproved frames fail before catalog and login; approved frames retain login policy',async()=>{
 let state,catalogCalls=0,sessionCalls=0,widgets=[];
 const legacy=['xiayigejiaqi'];
 let row={component:'custom',iframeSrc:'https://unknown.example/',requiresLogin:true};
 const gate=createGateController({getApp:()=>({row,component:row.component}),external:legacy,
  resolveFrame:(component,src)=>component==='approved'&&src==='https://allowed.example/'?{kind:'external',src}:null,
  loadCatalog:async()=>{catalogCalls++;return widgets;},session:async()=>{sessionCalls++;return null;},update:value=>{state=value;}});
 gate.start();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(state.kind,'invalid');assert.equal(catalogCalls,0);assert.equal(sessionCalls,0);
 row={component:'xiayigejiaqi'};await gate.refresh();assert.equal(state.kind,'invalid');
 row={component:'approved',iframeSrc:'https://allowed.example/',requiresLogin:true};
 await gate.refresh();assert.equal(state.kind,'guest');assert.equal(sessionCalls,1);
 row={component:'approved',iframeSrc:'https://allowed.example/'};
 widgets=[{component:'approved',requiresLogin:true}];
 await gate.refresh();assert.equal(state.kind,'guest');assert.equal(sessionCalls,2);
 gate.stop();
});
test('desktop and standalone adapters route frame intent to the protected renderer',async()=>{
 const root=new URL('../../../vendor/itab-2.3.31/chunks/',import.meta.url);
 const desktop=adaptItabDialogHost(adaptRestoredToolFrames('/chunks/index-DVIbFOB3.js',await readFile(new URL('index-DVIbFOB3.js',root)))).toString();
 assert.match(desktop,/__aitabFrameIntent\(j\(n\)\.row,j\(n\)\.component,__aitabExternalFrames\)&&j\(n\)\.visible/);
 assert.match(desktop,/modalClass:"dialog-app"/);
 assert.match(desktop,/iframeSrc:j\(n\)\.iframeSrc/);
 const standalone=adaptItabStandaloneGate(adaptRestoredToolFrames('/chunks/app-BFeJIycl.js',await readFile(new URL('app-BFeJIycl.js',root)))).toString();
 assert.match(standalone,/__aitabFrameIntent\(C\.value,E\.value\|\|C\.value\?\.component,__aitabExternalFrames\)\?__aitabH\(__aitabRestoredToolFrame/);
 assert.match(standalone,/iframeSrc:C\.value\?\.iframeSrc/);
 assert.match(desktop,/row:j\(n\)\.row/);
 const frame=await readFile(new URL('../src/browser/restored-tool-frame.mjs',import.meta.url),'utf8');
 assert.match(frame,/event\.source!==this\.\$refs\.zipFrame\?\.contentWindow\|\|event\.origin!=='null'/);
 assert.match(frame,/method:'aitab\.init'/);
 assert.match(frame,/frameToken/);
 assert.match(frame,/identity\.user\.userId,appId/);
});
test('gate follows verified cookie identity and discards stale requests',async()=>{
 let user=null,updates=[],release;
 const gate=createGateController({getApp:()=>({component:'gallery'}),loadCatalog:async()=>[],session:async()=>user,update:s=>updates.push(s)});
 gate.start();await new Promise(resolve=>setImmediate(resolve));assert.equal(updates.at(-1).kind,'guest');
 user={userId:'alice'};await gate.refresh();assert.deepEqual([updates.at(-1).kind,updates.at(-1).identity],['ready','alice']);
 user={userId:'bob'};await gate.refresh();assert.equal(updates.at(-1).identity,'bob');
 user=null;await gate.refresh();assert.equal(updates.at(-1).kind,'guest');
 gate.stop();
 const slow=createGateController({getApp:()=>({component:'gallery'}),loadCatalog:async()=>[],session:()=>new Promise(r=>{release=r;}),update:s=>updates.push(s)});
 slow.start();await new Promise(resolve=>setImmediate(resolve));slow.stop();release({userId:'alice'});await new Promise(resolve=>setImmediate(resolve));assert.equal(updates.at(-1).kind,'guest');
});
test('failed catalog and malformed session never authorize mount',async()=>{
 let state;const gate=createGateController({getApp:()=>({component:'missing'}),loadCatalog:async()=>{throw Error('offline');},session:async()=>({userId:'x'}),update:s=>state=s});
 gate.start();await new Promise(resolve=>setImmediate(resolve));assert.equal(state.kind,'error');gate.stop();
 assert.equal(await readCookieSession(async()=>new Response('',{status:401})),null);
 await assert.rejects(readCookieSession(async()=>Response.json({data:{user:{id:'x'}}})));
});
test('standalone protected apps still reach the login gate when the catalog is unavailable',async()=>{
 let state;
 const gate=createGateController({getApp:()=>({component:'gallery'}),loadCatalog:async()=>{throw Error('offline');},session:async()=>null,update:value=>{state=value;}});
 gate.start();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(state.kind,'guest');
 gate.stop();
});

test('a session becoming authenticated during login does not mount the protected window',async()=>{
 const source=await readFile(new URL('../src/browser/app-login-gate.mjs',import.meta.url),'utf8');
 const component=new Function('h','Fragment',source.replace(/^import .*;\r?$/gm,'').replace('export async function','async function').replace('export default','return'))((_tag,_props,body)=>body,Symbol());
 const owner={gate:{kind:'guest'},loginRequested:true,$slots:{default:()=>['相册内容']}};
 component.methods.applyGate.call(owner,{kind:'ready',identity:'new-account'});
 assert.equal(component.render.call(owner),null);
 owner.loginRequested=false;
 component.methods.applyGate.call(owner,{kind:'ready',identity:'new-account'});
 assert.deepEqual(component.render.call(owner),['相册内容']);
});
