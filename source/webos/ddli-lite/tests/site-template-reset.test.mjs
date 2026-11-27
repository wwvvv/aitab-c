import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createTemplate} from '../src/template.mjs';
import {createSiteTemplate} from '../src/site-template.mjs';
import {createDocumentHandler} from '../src/handler.mjs';
import {csrfFor} from '../../ddli-api/src/lib/contracts.mjs';
const origin='https://itab.example.invalid',token='a'.repeat(43),secret='test-only-not-deployment-secret-1234567890';
const defaults={schemaVersion:1,navConfig:[],baseConfig:{theme:'initial'}};
function fixture(){
  let custom={...defaults,baseConfig:{theme:'published'}},broken=false;
  let row={revision:7,document:{...defaults,baseConfig:{theme:'personal'}}},writes=0;
  const site=createSiteTemplate({fallback:createTemplate(defaults),createTemplate,
    readDefault:async()=>{if(broken)throw Error('private database failure');return custom}});
  const handle=createDocumentHandler({origin,csrfSecret:secret,initialDesktop:defaults,loadTemplate:v=>site.snapshot(v),documents:{
    read:async(_token,kind)=>{assert.equal(_token,token);assert.equal(kind,'desktop');return {stored:structuredClone(row)}},
    write:async(_token,kind,revision,document)=>{
      assert.equal(_token,token);assert.equal(kind,'desktop');assert.equal(revision,row.revision);
      writes++;row={revision:revision+1,document};return {revision:row.revision};
    },
  }});
  return {site,handle,get row(){return row},get writes(){return writes},change(value){custom=value},break(){broken=true}};
}
async function preview(f){const response=await f.site.handle(new Request(origin+'/catalog/desktop-template'));assert.equal(response.status,200);return (await response.json()).data}
function resetRequest(t,requestId=randomUUID()){
  return new Request(origin+'/dtab/desktop/reset',{method:'POST',headers:{origin,'content-type':'application/json',
    'x-dtab-client':'newtab-v1','x-dtab-csrf':csrfFor(token,secret),cookie:'ddli_web_token='+token},
    body:JSON.stringify({kind:'base',expectedRevision:7,templateVersion:t.version,templateContentHash:t.contentHash,requestId})});
}
test('reset consumes the same administrator template as public preview; receipt replay does not rewrite',async()=>{
  const f=fixture(),t=await preview(f),id=randomUUID();
  assert.equal(t.baseConfig.theme,'published');
  const response=await f.handle(resetRequest(t,id));assert.equal(response.status,200);
  const data=(await response.json()).data;
  assert.equal(data.revision,8);assert.equal(data.desktop.baseConfig.theme,'published');
  assert.deepEqual(data.desktop.navConfig,defaults.navConfig);assert.equal(f.writes,1);
  f.change({...defaults,baseConfig:{theme:'new publication'}});
  const replay=await f.handle(resetRequest(t,id));assert.equal(replay.status,200);
  assert.equal((await replay.json()).data.reset.replayed,true);assert.equal(f.writes,1);
});
test('changed publication rejects old preview without replacing personal desktop',async()=>{
  const f=fixture(),t=await preview(f);
  f.change({...defaults,baseConfig:{theme:'changed'}});
  assert.equal((await f.handle(resetRequest(t))).status,404);
  assert.equal(f.writes,0);assert.equal(f.row.document.baseConfig.theme,'personal');
});
test('template read failure cannot silently fall back to startup defaults',async()=>{
  const f=fixture(),t=await preview(f);f.break();
  const response=await f.handle(resetRequest(t));assert.equal(response.status,502);
  assert.ok(!(await response.text()).includes('private database'));
  assert.equal(f.writes,0);
  assert.equal((await f.site.handle(new Request(origin+'/catalog/desktop-template'))).status,503);
});
test('clearing administrator default makes preview and reset select the same release fallback',async()=>{
  const f=fixture();f.change(null);const t=await preview(f);
  assert.equal(t.baseConfig.theme,'initial');assert.equal((await f.handle(resetRequest(t))).status,200);
  assert.equal(f.row.document.baseConfig.theme,'initial');
});
