import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseLoginData} from '../src/browser/login-selection.mjs';
const cloud={desktop:{schemaVersion:1,baseConfig:{theme:'cloud'},navConfig:[]},apps:{schemaVersion:1,notes:[],todo:[],todoFolder:[]},notes:[],expected:{desktopRevision:1,appsRevision:1,notesCursor:1,notesEnabled:false}};
const local={desktop:{schemaVersion:1,baseConfig:{theme:'local'},navConfig:[]},apps:{schemaVersion:1,todo:[],todoFolder:[]},notes:[{id:1,title:'A',content:'B',fixed:false,ct:1,ut:2,extra:'kept'}]};
function options(){let writes=0;return {get writes(){return writes},value:{local,localTimestamp:2,owner:null,user:{userId:'a'},read:async()=>({...cloud,timestamp:1}),choose:async()=>'local',recapture:async()=>local,check:async()=>{},replace:async()=>{writes++;}}};}
test('identity change after choosing local aborts before remote write',async()=>{
 const f=options();let changed=false;f.value.choose=async()=>{changed=true;return 'local';};f.value.check=async()=>{if(changed)throw Error('identity changed');};await assert.rejects(chooseLoginData(f.value),/identity changed/);assert.equal(f.writes,0);
});
test('legacy note fields survive and numeric IDs normalize for the existing protocol',async()=>{
 const f=options();let input;f.value.replace=async value=>{input=value;throw Error('stop');};await assert.rejects(chooseLoginData(f.value),/stop/);assert.equal(input.notes[0].id,'1');assert.equal(input.notes[0].ut,2);assert.equal(input.notes[0].extra,'kept');assert.deepEqual(input.apps.notes,input.notes);
});
