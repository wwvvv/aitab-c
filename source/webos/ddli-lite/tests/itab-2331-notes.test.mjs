import test from 'node:test';import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';import vm from 'node:vm';import {spawnSync} from 'node:child_process';
import {adaptItabNotesStore,adaptItabNotesContent} from '../src/itab-2331-notes.mjs';
const contentOriginal=await readFile(new URL('../../../vendor/itab-2.3.31/chunks/Content-C5CDrI3p.js',import.meta.url));
const original=await readFile(new URL('../../../vendor/itab-2.3.31/chunks/store-CuC1e9UV.js',import.meta.url));
function fixture(source,note){
 const calls=[];const context=vm.createContext({ut:()=>note,ct:id=>calls.push(['purge',id]),lt:value=>calls.push(['apply',value]),j:{value:null}});
 const start=source.indexOf('function dt('),end=source.indexOf('d(y,',start);assert.ok(start>0&&end>start);
 const acknowledge=vm.runInContext(source.slice(start,end)+';dt',context);context.dt=acknowledge;
 const a=source.indexOf('applyPushResult:function('),b=source.indexOf(',collectPushItems:',a);
 const apply=vm.runInContext('('+source.slice(a+'applyPushResult:'.length,b)+')',context);
 return {acknowledge,apply,calls};
}
const pending=()=>({id:'n',content:'保存后继续编辑',is_dirty:true,clientSeq:3,version:1,deleted:false,lut:20});
test('original late acknowledgement loses dirty flag; adapter preserves later edit and advances base version',()=>{
 const old=pending();fixture(original.toString(),old).acknowledge('n',{clientSeq:2,version:2,ut:10});
 assert.equal(old.is_dirty,false,'reproduce original race');
 const note=pending();fixture(adaptItabNotesStore(original).toString(),note).acknowledge('n',{clientSeq:2,version:2,ut:10});
 assert.equal(note.is_dirty,true);assert.equal(note.clientSeq,3);assert.equal(note.version,2);
 assert.equal(note.content,'保存后继续编辑');assert.equal(note.lut,20);
});
test('late delete/conflict/noop never removes or replaces a later local edit',()=>{
 for(const result of [{status:'ok',deleted:true,version:2},{status:'conflict',note:{id:'n',content:'旧的'},replica:{id:'r',content:'副本'}},{status:'noop'}]){
  const note=pending(),store=fixture(adaptItabNotesStore(original).toString(),note);
  store.apply({...result,id:'n',clientSeq:2});assert.equal(note.is_dirty,true);assert.equal(note.content,'保存后继续编辑');assert.deepEqual(store.calls,[]);
 }
});
test('matching acknowledgement clears dirty, matching deletion purges, older server version is ignored',()=>{
 const source=adaptItabNotesStore(original).toString();
 const note=pending(),store=fixture(source,note);
 store.apply({status:'ok',id:'n',clientSeq:3,version:2,ut:30});assert.equal(note.is_dirty,false);assert.equal(note.version,2);
 store.apply({status:'ok',id:'n',clientSeq:3,version:1,deleted:true});assert.deepEqual(store.calls,[]);
 store.apply({status:'ok',id:'n',clientSeq:3,version:3,deleted:true});assert.deepEqual(store.calls,[['purge','n']]);
});
test('notes adaptation is digest pinned and syntactically valid',()=>{
 assert.throws(()=>adaptItabNotesStore(Buffer.from('changed')),/ITAB_NOTES_MODULE_CHANGED/);
 assert.equal(spawnSync(process.execPath,['--check','--input-type=module'],{input:adaptItabNotesStore(original),encoding:'utf8'}).status,0);
});

test('remote note title refreshes editor without marking a new local edit',()=>{
 const source=adaptItabNotesContent(contentOriginal).toString();
 const start=source.indexOf('function ddliSyncNoteTitle('),end=source.indexOf(';i(()=>Me.value?.title,ddliSyncNoteTitle)',start);
 assert.ok(start>0&&end>start);
 const note={id:'n',title:'另一页的新标题'},calls=[];
 const context=vm.createContext({Ne:false,Me:{value:note},Qe:n=>calls.push(['display',n.title]),qe:n=>calls.push(['manual',n.id]),Ke:n=>calls.push(['auto',n.id]),$e:()=>assert.fail('Remote title must not mark dirty')});
 const update=vm.runInContext(source.slice(start,end)+';ddliSyncNoteTitle',context);
 update();assert.deepEqual(calls,[['display','另一页的新标题'],['manual','n']]);
 calls.length=0;note.title='';update();assert.deepEqual(calls,[['display',''],['auto','n']]);
 calls.length=0;context.Ne=true;note.title="自动正文标题";update();assert.deepEqual(calls,[["display","自动正文标题"]]);
 calls.length=0;context.Me.value={};update();assert.deepEqual(calls,[]);
 assert.throws(()=>adaptItabNotesContent(Buffer.from('changed')),/ITAB_NOTES_CONTENT_CHANGED/);
 assert.equal(spawnSync(process.execPath,['--check','--input-type=module'],{input:source,encoding:'utf8'}).status,0);
});

test('only local editor updates mark body dirty; remote body observation does not echo',()=>{
 const originalWatch='([e,l],t)=>{const n=null==t?void 0:t[0],o=null==t?void 0:t[1];tl(),void 0!==n&&e===n&&Be.value&&l!==o&&$e()}';
 assert.ok(contentOriginal.toString().includes(originalWatch));
 let dirty=0,scheduled=0;
 const context=vm.createContext({Be:{value:true},Me:{value:{id:'n',content:'remote'}},tl:()=>scheduled++,$e:()=>dirty++});
 vm.runInContext('('+originalWatch+')',context)(['n','remote'],['n','old']);
 assert.equal(dirty,1,'original observer echoes accepted remote content');
 const adapted=adaptItabNotesContent(contentOriginal).toString();
 assert.ok(!adapted.includes(originalWatch),'remove the source-agnostic observer');
 const begin=adapted.indexOf('function ddliEditNoteBody('),end=adapted.indexOf(';function ddliSyncNoteTitle',begin);
 assert.ok(begin>0&&end>begin);
 const edit=vm.runInContext(adapted.slice(begin,end)+';ddliEditNoteBody',context);
 dirty=0;scheduled=0;edit('local');assert.equal(context.Me.value.content,'local');assert.equal(dirty,1);assert.equal(scheduled,1);
 edit('local');assert.equal(dirty,1,'same value is not another edit');
 context.Me.value.content='remote again';assert.equal(dirty,1,'accepted store update alone creates no dirty write');
 context.Me.value={};edit('ignored');assert.equal(dirty,1);
 assert.ok(adapted.includes('n[2]=ddliEditNoteBody'));assert.ok(adapted.includes('n[6]=ddliEditNoteBody'));
});
