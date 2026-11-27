import test from 'node:test';
import assert from 'node:assert/strict';
import {createCloudSync} from '../src/browser/cloud-sync.mjs';

const snapshot=()=>({desktop:{schemaVersion:1,baseConfig:{},navConfig:[{id:'g',children:[{id:'icon',pos:'4:1,1'}]}],unionConfig:[]},apps:{schemaVersion:1,notes:[],todo:[],todoFolder:[]},notes:[],expected:{desktopRevision:1,appsRevision:1,notesCursor:0,notesEnabled:true},timestamp:1,dataHash:'base'});
function fixture(local,remote){
 const choices=[],writes=[],applied=[];let reply=remote;
 const sync=createCloudSync({client:{async sync(operation,input){if(operation==='read')return structuredClone(reply);writes.push(input);throw Error('Unexpected write');}},capture:async()=>structuredClone(local),apply:async value=>applied.push(value),choose:async options=>{choices.push(options);return 'cancel';},backup:async()=>{},check:async()=>{},owner:()=> 'u',localTimestamp:()=>10});
 return {sync,choices,writes,applied,set reply(value){reply=value;}};
}
test('newer remote clock cannot silently replace a locally changed task list',async()=>{
 const base=snapshot(),local=structuredClone(base),remote=structuredClone(base);
 local.apps.todo=[{id:'local',content:'unsaved local task'}];remote.apps.todo=[{id:'remote',content:'other page task'}];remote.timestamp=100;remote.expected.appsRevision=2;
 const f=fixture(local,remote);f.sync.seed(base);
 await assert.rejects(f.sync.pull({userId:'u'}),error=>error.code==='DDLI_LOGIN_CANCELLED');
 assert.deepEqual(f.choices[0].local.apps.todo,local.apps.todo);assert.deepEqual(f.choices[0].cloud.apps.todo,remote.apps.todo);
 assert.deepEqual(f.applied,[]);assert.deepEqual(f.writes,[]);assert.equal(f.sync.state,'paused');
});
test('not-modified response cannot clear a paused conflict and upload without a decision',async()=>{
 const base=snapshot(),local=structuredClone(base);local.apps.todo=[{id:'local',content:'pending'}];
 const f=fixture(local,base);f.sync.seed(base);
 await assert.rejects(f.sync.resolve({user:{userId:'u'},forcePrompt:true}),error=>error.code==='DDLI_LOGIN_CANCELLED');
 f.reply={...base,notModified:true};
 await assert.rejects(f.sync.pull({userId:'u'}),error=>error.code==='DDLI_LOGIN_CANCELLED');
 assert.equal(f.choices[1].local.apps.todo[0].content,'pending');assert.deepEqual(f.applied,[]);assert.deepEqual(f.writes,[]);
});
test('derived viewport columns and V2 cursor metadata do not force a false conflict',async()=>{
 const base=snapshot();base.notes=[{id:'n',title:'note',content:'same',ut:1}];
 const local=structuredClone(base),remote=structuredClone(base);local.desktop.navConfig[0].children[0].pos='4:1,1;2:1,1';local.notes[0].ut=2;local.notes.push({id:'__itabNotesMeta__',cursor:9});
 remote.timestamp=100;remote.apps.todo=[{id:'remote',content:'new cloud task'}];
 const f=fixture(local,remote);f.sync.seed(base);await f.sync.pull({userId:'u'});
 assert.deepEqual(f.choices,[]);assert.equal(f.applied[0].apps.todo[0].content,'new cloud task');assert.deepEqual(f.writes,[]);
});
