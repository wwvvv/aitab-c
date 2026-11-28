import test from 'node:test';
import assert from 'node:assert/strict';
import {launchHistoryWeb} from '../../../../tools/history-web-launch.mjs';
import {ensureCheckedPgRunning} from '../../../../tools/history-pg-ensure.mjs';
import {testPgPasswordUrl} from './test-pg-credentials.mjs';

const env=()=>({DDLI_LITE_MODE:'local',DDLI_LITE_ORIGIN:'http://127.0.0.1:18149',
 DDLI_LITE_DATABASE_URL:`postgresql://ddlitab_runtime:${testPgPasswordUrl}@127.0.0.1:15439/ddli_lite_historyui_1793530000000_abcdef`,
 DDLI_LITE_CSRF_SECRET:'x'.repeat(32)});
const existing=()=>({Config:{Labels:{project:'ddlitab-history2331','com.docker.compose.project':'ddlitabhistory2331'}}});
function fixture({failure,web=existing()}={}){
 const events=[],state={written:null};
 const args={env:env(),
  async preflight({env:value}){events.push('preflight');assert.equal(value,args.env);if(failure==='preflight')throw Error('not ready');},
  async inspectExisting(){events.push('inspect');if(failure==='inspect')throw Error('cannot inspect');return web;},
  async writeConfig(value){events.push('write');if(failure==='write')throw Error('cannot write');state.written=value;},
  async compose(){events.push('compose');return 'started';}};
 return {args,events,state};
}
test('18149 startup checks web ownership before a preflight that may start shared PG',async()=>{
 const f=fixture(),before=structuredClone(f.args.env);assert.equal(await launchHistoryWeb(f.args),'started');
 assert.deepEqual(f.events,['inspect','preflight','write','compose']);assert.deepEqual(f.args.env,before);
 const written=f.state.written,url=new URL(written.DDLI_LITE_DATABASE_URL);
 assert.equal(url.hostname,'ddlitab-db');assert.equal(url.port,'5432');assert.equal(url.pathname,'/ddli_lite_historyui_1793530000000_abcdef');
 assert.equal(written.DDLI_LITE_CONTAINER,'history');assert.equal(written.DDLI_LITE_ORIGIN,'http://127.0.0.1:18149');
});
test('not ready, an uninspectable or foreign web container, and failed config write cannot trigger compose',async()=>{
 for(const failure of ['preflight','inspect','write']){
  const f=fixture({failure});await assert.rejects(launchHistoryWeb(f.args));assert.ok(!f.events.includes('compose'));
 }
 for(const web of [{Config:{Labels:{project:'foreign','com.docker.compose.project':'ddlitabhistory2331'}}},
  {Config:{Labels:{project:'ddlitab-history2331','com.docker.compose.project':'foreign'}}}]){
  const f=fixture({web});await assert.rejects(launchHistoryWeb(f.args));assert.deepEqual(f.events,['inspect']);
 }
});
test('an absent web container can be created only after the same readiness checks',async()=>{
 const f=fixture({web:null});assert.equal(await launchHistoryWeb(f.args),'started');
 assert.deepEqual(f.events,['inspect','preflight','write','compose']);
});
test('a wrong local DB or origin fails before any external I/O',async()=>{
 for(const mutate of [e=>{e.DDLI_LITE_ORIGIN='http://127.0.0.1:18148';},
  e=>{e.DDLI_LITE_DATABASE_URL=e.DDLI_LITE_DATABASE_URL.replace('15439','15440');},
  e=>{e.DDLI_LITE_DATABASE_URL=e.DDLI_LITE_DATABASE_URL.replace('ddlitab_runtime','postgres');}]){
  const f=fixture();mutate(f.args.env);await assert.rejects(launchHistoryWeb(f.args));assert.deepEqual(f.events,[]);
 }
});

test('web startup starts the checked shared PG only after web ownership and waits for readiness',async()=>{
 const f=fixture(),id='a'.repeat(64);let state='exited';
 f.args.preflight=()=>ensureCheckedPgRunning({
  async inspectResources(){f.events.push('pg-inspect');return {pg:{Id:id,state}};},
  validateResources(value,{allowStopped=false}={}){f.events.push('pg-validate');
   assert.ok(value.pg.state==='running'||allowStopped&&value.pg.state==='exited');return {state:value.pg.state};},
  async startById(value){f.events.push('pg-start');assert.equal(value,id);state='running';},
  async waitReady(){f.events.push('pg-ready');return {readOnly:true};},
 });
 assert.equal(await launchHistoryWeb(f.args),'started');
 assert.deepEqual(f.events,['inspect','pg-inspect','pg-validate','pg-inspect','pg-validate','pg-start',
  'pg-inspect','pg-validate','pg-ready','write','compose']);
});
test('a shared PG readiness failure stops before web config or compose, without stopping PG',async()=>{
 const f=fixture(),id='a'.repeat(64);let state='exited';
 f.args.preflight=()=>ensureCheckedPgRunning({
  async inspectResources(){return {pg:{Id:id,state}};},
  validateResources(value){return {state:value.pg.state};},
  async startById(){state='running';f.events.push('pg-start');},
  async waitReady(){throw Error('database still unavailable');},
 });
 await assert.rejects(launchHistoryWeb(f.args),error=>error.sharedPgStartRequested===true);
 assert.deepEqual(f.events,['inspect','pg-start']);
});
