import test from 'node:test';
import assert from 'node:assert/strict';
import {createSync} from '../src/sync.mjs';
import {createDocuments} from '../src/documents.mjs';
import {emptyApps} from '../../ddli-api/src/lib/contracts.mjs';

const token='a'.repeat(43),desktop={schemaVersion:1,navConfig:[],baseConfig:{}};
const id=n=>`${String(n).padStart(8,'0')}-1111-4111-8111-111111111111`;
function fixture({failWrite=false,owner='owner',enabled=false}={}){
 const calls=[],state={enabled,cursor:1,sync_timestamp:0},docs=[];
 const db={async query(sql,args=[]){
  calls.push({sql,args});
  if(sql.startsWith('SELECT member_id FROM')&&!sql.includes('AND member_id'))return {rows:[{member_id:owner}]};
  if(sql.startsWith('SELECT id FROM aitab_lite.members'))return {rows:[{id:owner}]};
  if(sql.startsWith('SELECT member_id FROM aitab_lite.sessions'))return {rows:[{member_id:owner}]};
  if(sql.startsWith('SELECT 1 FROM aitab_lite.sessions'))return {rows:[{}],rowCount:1};
  if(sql.startsWith('SELECT enabled,cursor'))return {rows:[{...state}]};
  if(sql.startsWith('SELECT kind,revision'))return {rows:docs};
  if(sql.startsWith('SELECT revision,document'))return {rows:docs.filter(row=>row.kind===args[1])};
  if(sql.startsWith('SELECT request_hash,result'))return {rows:[]};
  if(sql.startsWith('INSERT INTO aitab_lite.documents'))return failWrite?{rows:[],rowCount:0}:{rows:[{revision:1}],rowCount:1};
  if(sql.startsWith('UPDATE aitab_lite.notes_state')&&sql.includes('sync_timestamp'))return {rows:[{sync_timestamp:100}],rowCount:1};
  return {rows:[],rowCount:1};
 },release(){}};
 const pool={connect:async()=>db};
 return {calls,sync:createSync(pool,{initialDesktop:desktop}),documents:createDocuments(pool)};
}
const request=(snapshot,number,modules={})=>({requestId:id(number),baseTimestamp:snapshot.timestamp,baseDataHash:snapshot.dataHash,expected:snapshot.expected,modules,removedModules:[]});
test('default snapshot, conditional read and unchanged save preserve version without history',async()=>{
 const f=fixture(),snapshot=await f.sync.read(token);
 assert.deepEqual(snapshot.apps,emptyApps());assert.deepEqual(snapshot.notes,[]);
 assert.equal((await f.sync.read(token,{knownTimestamp:snapshot.timestamp,knownDataHash:snapshot.dataHash})).notModified,true);
 const result=await f.sync.write(token,request(snapshot,1));
 assert.equal(result.timestamp,snapshot.timestamp);assert.deepEqual(result.expected,snapshot.expected);
 assert.ok(!f.calls.some(call=>call.sql.startsWith('INSERT INTO aitab_lite.history_snapshots')));
 assert.ok(f.calls.some(call=>call.sql.startsWith('INSERT INTO aitab_lite.sync_receipts')));
});
test('changed save writes history and documents atomically and rejects stale bases',async()=>{
 const f=fixture(),snapshot=await f.sync.read(token),changed={...desktop,baseConfig:{theme:'dark'}};
 const result=await f.sync.write(token,{...request(snapshot,2,{desktop:changed}),timestamp:999999999999});
 assert.equal(result.timestamp,100);assert.equal(result.expected.desktopRevision,1);assert.equal(result.expected.appsRevision,1);
 assert.deepEqual(f.calls.find(call=>call.sql.startsWith('UPDATE aitab_lite.notes_state')&&call.sql.includes('sync_timestamp')).args,['owner']);
 const history=f.calls.find(call=>call.sql.startsWith('INSERT INTO aitab_lite.history_snapshots'));
 assert.deepEqual(JSON.parse(history.args[3]).desktop,desktop);
 assert.ok(f.calls.some(call=>call.sql==='COMMIT'));
 await assert.rejects(f.sync.write(token,{...request(snapshot,3),baseTimestamp:1}),{status:409});
 assert.equal(f.calls.at(-1).sql,'ROLLBACK');
});
test('failed document CAS rolls back the pre-save snapshot',async()=>{
 const f=fixture({failWrite:true}),snapshot=await f.sync.read(token);
 await assert.rejects(f.sync.write(token,request(snapshot,4,{desktop:{...desktop,baseConfig:{theme:'dark'}}})),{status:409});
 assert.ok(f.calls.some(call=>call.sql.startsWith('INSERT INTO aitab_lite.history_snapshots')));
 assert.equal(f.calls.at(-1).sql,'ROLLBACK');
});
test('legacy document writes take the sync lock and advance its version',async()=>{
 const f=fixture();await f.documents.write(token,'desktop',0,desktop);
 assert.ok(f.calls.findIndex(call=>call.sql.startsWith('SELECT enabled,cursor'))<f.calls.findIndex(call=>call.sql.startsWith('INSERT INTO aitab_lite.documents')));
 assert.ok(f.calls.some(call=>call.sql.startsWith('UPDATE aitab_lite.notes_state')&&call.sql.includes('sync_timestamp')));
});
test('snapshot and receipt queries use the authenticated owner',async()=>{
 const a=fixture({owner:'alice'}),b=fixture({owner:'bob'});
 const snapshot=await a.sync.read(token);
 await a.sync.write(token,request(snapshot,5,{desktop:{...desktop,baseConfig:{theme:'dark'}}}));
 await b.sync.read('b'.repeat(43));
 for(const call of a.calls.filter(call=>call.sql.includes('owner_id=$1')||call.sql.startsWith('INSERT INTO aitab_lite.history_snapshots')||call.sql.startsWith('INSERT INTO aitab_lite.documents')||call.sql.startsWith('INSERT INTO aitab_lite.sync_receipts')))assert.equal(call.args[0],'alice');
 for(const call of b.calls.filter(call=>call.sql.includes('owner_id=$1')))assert.equal(call.args[0],'bob');
});
test('V2 rejects legacy apps note changes',async()=>{
 const f=fixture({enabled:true}),snapshot=await f.sync.read(token);
 const apps={...emptyApps(),notes:[{id:'legacy',title:'x',content:'',fixed:false,ct:1,ut:1}]};
 await assert.rejects(f.sync.write(token,request(snapshot,6,{apps})),{status:409});
 assert.equal(f.calls.at(-1).sql,'ROLLBACK');
});
