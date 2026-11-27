import test from 'node:test';
import assert from 'node:assert/strict';
import {removedComponents,retiredComponents,removeRetiredNav,removeRetiredDesktop} from '../src/retired-components.mjs';
import {retireMiniGamesNav} from '../src/app-center-games-cutover.mjs';
import {createDocuments} from '../src/documents.mjs';
import {createHistory} from '../src/history.mjs';
import {createTemplate} from '../src/template.mjs';
import {migrateStoredComponents,seedGuestTemplate} from '../src/browser/startup.mjs';
import {emptyApps} from '../../ddli-api/src/lib/contracts.mjs';

const token='a'.repeat(43),snapshotId='22222222-2222-4222-8222-222222222222',requestId='11111111-1111-4111-8111-111111111111';
const desktop=()=>({schemaVersion:1,navConfig:[{id:'group',name:'桌面',children:[{id:'folder',children:[{id:'pdf',component:'pdfConvert'},{id:'nested',children:[{component:'aippt'},{component:'gallery',config:{favorite:'old'}},{component:'reader',config:{book:'keep'}},{component:'timestamp',config:{unit:'seconds',sample:0}}]}]},{id:'link',url:'https://example.test/'},{id:'game',component:'games'},{id:'notes',component:'notes'}]}],baseConfig:{theme:'dark'},unionConfig:[{id:'keep'}]});
const options={retireMiniGamesNav,removeRetiredNav,removedComponents};
function storage(initial=[]){const data=new Map(initial);let writes=0;return {data,get writes(){return writes},getItem:k=>data.get(k)??null,setItem:(k,v)=>{writes++;data.set(k,v)},removeItem:k=>data.delete(k)};}
function assertClean(value){const children=value.navConfig[0].children;assert.deepEqual(children[0].children,[{id:'nested',children:[{component:'gallery',config:{favorite:'old'}},{component:'reader',config:{book:'keep'}},{component:'timestamp',config:{unit:'seconds',sample:0}}]}]);assert.equal(children[1].url,'https://example.test/');assert.equal(children[2].component,'appcenter');assert.equal(children[3].component,'notes');assert.deepEqual(value.baseConfig,{theme:'dark'});assert.deepEqual(value.unionConfig,[{id:'keep'}]);}
function database(initial){let row=structuredClone(initial),revision=1;const db={release(){},async query(sql,params=[]){
 if(sql.startsWith('SELECT member_id FROM aitab_lite.sessions'))return {rows:[{member_id:'owner'}]};
 if(sql.startsWith('SELECT id FROM aitab_lite.members'))return {rows:[{id:'owner'}]};
 if(sql.startsWith('SELECT 1 FROM aitab_lite.sessions'))return {rowCount:1,rows:[{}]};
 if(sql.startsWith('SELECT enabled,cursor,legacy_snapshot'))return {rows:[{enabled:false,cursor:1,sync_timestamp:0}]};
 if(sql.startsWith('UPDATE aitab_lite.notes_state')&&sql.includes('sync_timestamp'))return {rows:[{sync_timestamp:1}],rowCount:1};
 if(sql.startsWith('SELECT revision,document FROM aitab_lite.documents'))return {rows:[{revision,document:structuredClone(row)}]};
 if(sql.startsWith('UPDATE aitab_lite.documents')){row=JSON.parse(params[2]);revision++;return {rowCount:1,rows:[{revision}]};}
 return {rows:[],rowCount:1};
 }};return {pool:{connect:async()=>db},get document(){return row}};}

test('recursive removal is copy-on-write, idempotent and leaves input and other settings intact',()=>{
 const source=desktop(),before=structuredClone(source),result=removeRetiredDesktop(source);
 assert.deepEqual(source,before);assert.notEqual(result,source);assert.notEqual(result.navConfig,source.navConfig);
 assert.equal(result.baseConfig,source.baseConfig);assert.equal(result.navConfig[0].children[1],source.navConfig[0].children[1]);
 assert.equal(removeRetiredDesktop(result),result);assert.equal(removeRetiredNav(result.navConfig),result.navConfig);
 assert.equal(result.navConfig[0].children[0].children[0].children[0].component,'gallery');
 assert.equal(result.navConfig[0].children[2].component,'games');assert.deepEqual(result.unionConfig,[{id:'keep'}]);
});

test('account reads and writes sanitize without mutating the submitted or stored input',async()=>{
 const source=desktop(),before=structuredClone(source),db=database(source),documents=createDocuments(db.pool);
 const read=await documents.read(token,'desktop');assertClean(read.stored.document);assert.deepEqual(db.document,before);
 await documents.write(token,'desktop',1,source);assertClean(db.document);assert.deepEqual(source,before);
 assertClean((await documents.read(token,'desktop')).stored.document);
});

test('templates and fresh or existing guest storage apply conversion without touching unrelated caches',async()=>{
 const source=desktop(),before=structuredClone(source),template=createTemplate(source);assertClean(template.desktop);assertClean(template.snapshot());assert.deepEqual(source,before);
 const existing=storage([['navConfig',JSON.stringify(source.navConfig)],['baseConfig',JSON.stringify(source.baseConfig)],['app-pdfConvert','old'],['app-aippt','old'],['app-gallery','old'],['app-games','old'],['app-reader','books'],['app-notes','notes'],['app-timestamp','conversion settings'],['app-pdfConvert-extra','keep'],['books','keep']]);
 assert.equal(await seedGuestTemplate({storage:existing,fetchImpl:()=>assert.fail('existing guest must not fetch')}),false);
 migrateStoredComponents(existing,options);assertClean({...source,navConfig:JSON.parse(existing.data.get('navConfig'))});
 for(const id of retiredComponents)assert.equal(existing.data.has('app-'+id),false);
 for(const key of ['app-gallery','app-reader','app-notes','app-pdfConvert-extra','books'])assert.ok(existing.data.has(key));
 assert.equal(existing.data.get('app-timestamp'),'conversion settings');
 const writes=existing.writes;migrateStoredComponents(existing,options);assert.equal(existing.writes,writes);
 const fresh=storage();await seedGuestTemplate({storage:fresh,fetchImpl:async()=>({ok:true,json:async()=>({code:200,data:template.snapshot()})})});migrateStoredComponents(fresh,options);assertClean({...source,navConfig:JSON.parse(fresh.data.get('navConfig'))});
});

test('history restore sanitizes legacy desktop before direct database update',async()=>{
 const source=desktop(),before=structuredClone(source),apps=emptyApps(),expected={desktopRevision:1,appsRevision:1,notesCursor:1,notesEnabled:false};let written;
 const db={release(){},async query(sql,params=[]){
  if(sql.startsWith('SELECT member_id FROM aitab_lite.sessions'))return {rows:[{member_id:'owner'}]};
  if(sql.startsWith('SELECT id FROM aitab_lite.members'))return {rows:[{id:'owner'}]};
  if(sql.startsWith('SELECT 1 FROM aitab_lite.sessions'))return {rowCount:1,rows:[{}]};
  if(sql.startsWith('SELECT enabled,cursor,legacy_snapshot'))return {rows:[{enabled:false,cursor:1,sync_timestamp:0}]};
  if(sql.startsWith('SELECT request_hash,action,result'))return {rows:[]};
  if(sql.startsWith('SELECT kind,revision,document'))return {rows:[{kind:'desktop',revision:1,document:{...source,navConfig:[]}},{kind:'apps',revision:1,document:apps}]};
  if(sql.startsWith('SELECT id,label,reason,created_at,snapshot'))return {rows:[{snapshot:{schemaVersion:1,desktop:source,apps,notes:[],expected}}]};
  if(sql.startsWith('UPDATE aitab_lite.documents')){written=JSON.parse(params[2]);return {rowCount:1,rows:[{revision:2}]};}
  if(sql.startsWith('UPDATE aitab_lite.notes_state')&&sql.includes('sync_timestamp'))return {rows:[{sync_timestamp:1}],rowCount:1};
  return {rows:[],rowCount:1};
 }};
 await createHistory({connect:async()=>db}).restore(token,{requestId,snapshotId,scopes:['desktop'],expected});
 assertClean(written);assert.deepEqual(source,before);
});
