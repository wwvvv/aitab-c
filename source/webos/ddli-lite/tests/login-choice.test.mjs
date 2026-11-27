import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseLoginData} from '../src/browser/login-selection.mjs';
const data=(theme='cloud')=>({desktop:{schemaVersion:1,baseConfig:{theme},navConfig:[],unionConfig:[]},apps:{schemaVersion:1,notes:[],todo:[],todoFolder:[]},notes:[],expected:{desktopRevision:1,appsRevision:1,notesCursor:1,notesEnabled:false}});
function setup({owner=null,choices=['cloud'],cloud=data(),local=data('local'),localTimestamp=2}={}){
 const writes=[],backups=[];let selected=0,current={...cloud,timestamp:1};
 const args={local,localTimestamp,owner,user:{userId:'a'},read:async()=>structuredClone(current),replace:async value=>{writes.push(value);current={...value,timestamp:3,expected:{...value.expected,desktopRevision:2}};},choose:async()=>choices[selected++],check:async()=>{},recapture:async()=>structuredClone(local),backup:async(...v)=>backups.push(v)};
 return {args,writes,backups,get selected(){return selected;},set cloud(value){current=value;}};
}
test('cloud choice skips local backup and remote write',async()=>{
 const f=setup();const result=await chooseLoginData(f.args);assert.equal(result.desktop.baseConfig.theme,'cloud');assert.equal(f.writes.length,0);assert.equal(f.backups.length,0);
});
test('newer cloud is adopted automatically; forced conflicts are not',async()=>{
 const f=setup({localTimestamp:0});await chooseLoginData(f.args);assert.equal(f.selected,0);assert.equal(f.backups.length,0);
 const g=setup({localTimestamp:0});g.args.forcePrompt=true;await chooseLoginData(g.args);assert.equal(g.selected,1);
});
test('local choice commits complete scopes with expected revision without backup',async()=>{
 const f=setup({choices:['local']});await chooseLoginData(f.args);assert.equal(f.writes.length,1);assert.equal(f.writes[0].desktop.baseConfig.theme,'local');assert.deepEqual(f.writes[0].expected,data().expected);assert.deepEqual(f.writes[0].notes,[]);assert.deepEqual(f.writes[0].apps.todo,[]);assert.equal(f.backups.length,0);
});
test('different owner cannot upload or merge',async()=>{
 for(const choices of [['local'],[{choice:'merge',priority:'cloud'}]]){const f=setup({owner:'other',choices});await assert.rejects(chooseLoginData(f.args));assert.equal(f.writes.length,0);assert.equal(f.backups.length,0);}
});
test('conflict reads a new snapshot and asks again, never blind retries',async()=>{
 const f=setup({choices:['local','cloud']});let attempts=0;
 f.args.replace=async()=>{attempts++;f.cloud={...data('new cloud'),timestamp:9,expected:{...data().expected,desktopRevision:2}};throw Object.assign(Error('conflict'),{status:409});};
 const result=await chooseLoginData(f.args);assert.equal(attempts,1);assert.equal(f.selected,2);assert.equal(result.desktop.baseConfig.theme,'new cloud');
});
test('local edits during read force a decision even with a newer cloud',async()=>{
 const f=setup({localTimestamp:0});f.args.recapture=async()=>data('changed');await chooseLoginData(f.args);assert.equal(f.selected,1);assert.equal(f.writes.length,0);
});
test('offline read does not write',async()=>{
 const f=setup();f.args.read=async()=>{throw Error('offline');};await assert.rejects(chooseLoginData(f.args),/offline/);assert.equal(f.writes.length,0);
});
test('same data needs no choice or remote write',async()=>{
 const f=setup({local:data(),cloud:data()});await chooseLoginData(f.args);assert.equal(f.selected,0);assert.equal(f.writes.length,0);
});
test('V2 replacement preserves legacy notes while sending current visible notes separately',async()=>{
 const cloud=data();cloud.expected.notesEnabled=true;cloud.apps.notes=[{id:'legacy'}];const f=setup({cloud,choices:['local']});await chooseLoginData(f.args);assert.deepEqual(f.writes[0].apps.notes,[{id:'legacy'}]);assert.deepEqual(f.writes[0].notes,[]);
});
test('revision change during read forces a decision even when content matches',async()=>{
 const local={...data('local'),revision:1},f=setup({local,localTimestamp:0});
 f.args.recapture=async()=>({...data('local'),revision:2});await chooseLoginData(f.args);assert.equal(f.selected,1);
});
test('local edits after choosing trigger a fresh decision',async()=>{
 const f=setup({choices:['local','cloud']});let count=0;
 f.args.recapture=async()=>++count===1?data('local'):data('changed');
 await chooseLoginData(f.args);assert.equal(f.selected,2);assert.equal(f.writes.length,0);
});
test('explicit cancellation preserves both snapshots and performs no write or backup',async()=>{
 const f=setup({choices:['cancel']}),before=structuredClone(f.args.local);
 await assert.rejects(chooseLoginData(f.args),error=>error.code==='DDLI_LOGIN_CANCELLED');
 assert.deepEqual(f.args.local,before);assert.deepEqual(f.writes,[]);assert.deepEqual(f.backups,[]);
});

test('a derived viewport extension during a choice does not ask for the same decision again',async()=>{
 const local=data('local');local.desktop.navConfig=[{id:'g',children:[{id:'icon',pos:'14:1,1'}]}];
 const f=setup({local});let captures=0;
 f.args.recapture=async()=>{const next=structuredClone(local);if(++captures>1)next.desktop.navConfig[0].children[0].pos='14:1,1;4:1,1';return next;};
 await chooseLoginData(f.args);
 assert.equal(f.selected,1);assert.deepEqual(f.writes,[]);
});
