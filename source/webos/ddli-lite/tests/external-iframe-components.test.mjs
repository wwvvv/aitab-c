import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {externalIframeAllowlist,frameSources,resolveAppFrame,hasExternalIframe} from '../src/external-iframe-components.mjs';

test('default policy permits only safe local paths and native apps',()=>{
 assert.deepEqual(externalIframeAllowlist,[]);
 assert.deepEqual(frameSources(),[]);
 assert.deepEqual(resolveAppFrame('reader','/lightread/'),{kind:'local',src:'/lightread/'});
 for(const src of ['https://widget.itab.link/app','//example.test/','/\\example.test/','/\t/example.test/','',0])assert.equal(resolveAppFrame('reader',src),null);
 for(const src of ['/aitab-assets/live/remote.html','/bing-assets/th','/a/../aitab-assets/live/x','/%61itab-assets/live/x','/a/%2e%2e/bing-assets/th'])assert.equal(resolveAppFrame('reader',src),null);
 assert.deepEqual(resolveAppFrame('reader','/lightread/?value=%20'),{kind:'local',src:'/lightread/?value=%20'});
 assert.equal(hasExternalIframe({component:'reader'}),false);
 for(const iframeSrc of [undefined,null,''])assert.equal(hasExternalIframe({component:'custom',insetType:'iframe',iframeSrc}),true);
 assert.equal(hasExternalIframe({component:'custom',insetType:'iframe',iframeSrc:'/local/app'}),false);
 assert.equal(hasExternalIframe({component:'imgCompress'}),true);
 assert.equal(hasExternalIframe({component:'reader',iframeSrc:0}),true);
});

test('bundled speedtest runs its native implementation; a saved external URL still needs approval',async()=>{
 const {isAppFrameIntent}=await import('../src/browser/app-login-logic.mjs');
 for(const [iframeSrc,blocked] of [[undefined,false],['',false],['https://unapproved.invalid/',true]]){
  const row={component:'speedtest',insetType:'iframe',iframeSrc};
  assert.equal(hasExternalIframe(row),blocked);
  assert.equal(isAppFrameIntent(row,row.component),blocked);
 }
});

test('approved exact component and URL generate safe CSP origins and SQL conditions',async()=>{
 const source=await readFile(new URL('../src/external-iframe-components.mjs',import.meta.url),'utf8');
 const entries=[
  {component:'approved',src:'https://example.test/app?x=1'},
  {component:'second',src:'https://example.test/other'},
  {component:'bad',src:'https://*.example.test/'},
  {component:'bad',src:'https://user@example.test/'},
  {component:'bad',src:'https://example.test:443/'},
  {component:'bad',src:'http://example.test/'},
 ];
 const fixture=source.replace('externalIframeAllowlist=Object.freeze([])','externalIframeAllowlist=Object.freeze('+JSON.stringify(entries)+')');
 const policy=await import('data:text/javascript;base64,'+Buffer.from(fixture).toString('base64'));
 assert.deepEqual(policy.frameSources(),['https://example.test']);
 assert.deepEqual(policy.resolveAppFrame('approved',entries[0].src),{kind:'external',src:entries[0].src});
 assert.equal(policy.hasExternalIframe({component:'approved',iframeSrc:entries[0].src}),false);
 for(const [component,src] of [['other',entries[0].src],['approved','https://example.test/app?x=2'],...entries.slice(2).map(({component,src})=>[component,src])])assert.equal(policy.resolveAppFrame(component,src),null);
 assert.match(policy.localIframeSql,/approved/);
 assert.match(policy.localIframeSql,/https:\/\/example\.test\/app\?x=1/);
 assert.doesNotMatch(policy.localIframeSql,/\*\.example/);
});
