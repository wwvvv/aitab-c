import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import vm from 'node:vm';
import {adaptItabGroupsModule} from '../src/itab-2331-groups.mjs';
import {containsProtectedDesktopEntry} from '../src/desktop-entries.mjs';
test('original group add/edit schedules navigation persistence after mutation',async()=>{
 const original=await readFile(new URL('../../../../source/vendor/itab-2.3.31/chunks/HomeNavGroup-CBVR3ude.js',import.meta.url));
 const source=adaptItabGroupsModule(original).toString();
 assert.throws(()=>adaptItabGroupsModule(Buffer.from('changed')),/ITAB_GROUPS_MODULE_CHANGED/);
 assert.equal(spawnSync(process.execPath,['--check','--input-type=module'],{input:source,encoding:'utf8'}).status,0);
 const start=source.indexOf('function ca(){'),end=source.indexOf('function ra(',start);
 const body=source.slice(start,end);assert.match(body,/api\.SAVE_CONFIG\("navConfig",true\)/);
 for(const mode of ['add','edit']){
  const pending=[],groups={value:[{id:'first',name:'old',icon:'home',children:[]}]};
  const context={oa:{value:mode},Fe:groups,Ze:{name:'test',icon:'code',id:'first'},ta:0,We:{addVisible:true},L:()=> 'added',queueMicrotask:fn=>pending.push(fn)};
  vm.runInNewContext(body+'ca()',context);
  assert.equal(groups.value[mode==='add'?1:0].name,'test');
  assert.equal(context.We.addVisible,false);assert.equal(pending.length,1);
 }
 assert.ok(source.includes('a.id===H.value&&R(Fe.value[0].id);queueMicrotask('),'Deletion must also save navigation');
});

test('group confirmation cancellation is handled without changing or saving groups',async()=>{
 const original=await readFile(new URL('../../../../source/vendor/itab-2.3.31/chunks/HomeNavGroup-CBVR3ude.js',import.meta.url));
 const source=adaptItabGroupsModule(original).toString();
 const start=source.indexOf('function ra('),end=source.indexOf('function pa(',start);
 for(const reason of ['cancel','close',new Error('dialog failed')]){
  let rejectionHandler;const groups=[{id:'a'},{id:'b'}],saved=[],alerts=[];
  const context={We:{contextmenuVisible:true},Fe:{value:groups},ta:1,H:{value:'a'},R:()=>assert.fail('Must not switch group'),
   n:{confirm:()=>({then:()=>({catch:fn=>{rejectionHandler=fn}})})},o:()=>{},queueMicrotask:fn=>saved.push(fn),alert:msg=>alerts.push(msg)};
  vm.runInNewContext(source.slice(start,end)+'ra({key:"del"})',context);
  assert.equal(typeof rejectionHandler,'function','Native confirm promise must handle rejection');
  rejectionHandler(reason);
  assert.deepEqual(context.Fe.value,[{id:'a'},{id:'b'}]);assert.equal(saved.length,0);
  assert.equal(alerts.length,typeof reason==='string'?0:1);
 }
});

test('group deletion confirms exact identity and rechecks last-group guard at commit',async()=>{
 const original=await readFile(new URL('../../../../source/vendor/itab-2.3.31/chunks/HomeNavGroup-CBVR3ude.js',import.meta.url));
 const source=adaptItabGroupsModule(original).toString();
 const start=source.indexOf('function ra('),end=source.indexOf('function pa(',start);
 assert.ok(start>=0&&end>start);
 function harness(groups,selected=0){
  let accept;
  const saves=[],warnings=[],switches=[];
  const context={DDLI_containsProtected:containsProtectedDesktopEntry,We:{contextmenuVisible:true},Fe:{value:groups},ta:selected,H:{value:groups[selected]?.id},R:id=>switches.push(id),
   n:{confirm:()=>({then:fn=>{accept=fn;return {catch:()=>{}}}})},o:msg=>warnings.push(msg),queueMicrotask:fn=>saves.push(fn)};
  vm.runInNewContext(source.slice(start,end)+'ra({key:"del"})',context);
  return {context,saves,warnings,switches,confirm:()=>accept?.()};
 }
 const a={id:'a',name:'A',children:[]},b={id:'b',name:'B',children:[]},c={id:'c',name:'C',children:[]};
 const changed=harness([a,b,c],1);
 assert.deepEqual(changed.context.Fe.value,[a,b,c]);assert.equal(changed.saves.length,0,'No deletion before confirmation');
 changed.context.Fe.value=[b,a,c];changed.confirm();
 assert.deepEqual(changed.context.Fe.value,[a,c],'Delete chosen ID, not stale array index');
 assert.deepEqual(changed.switches,['a']);assert.equal(changed.saves.length,1);
 const vanished=harness([a,b],1);vanished.context.Fe.value=[a,c];vanished.confirm();
 assert.deepEqual(vanished.context.Fe.value,[a,c]);assert.equal(vanished.saves.length,0);
 const replaced=harness([a,b],1);const replacement={...b,name:'new account or reloaded group'};replaced.context.Fe.value=[a,replacement];replaced.confirm();
 assert.deepEqual(replaced.context.Fe.value,[a,replacement]);assert.equal(replaced.saves.length,0);
 const last=harness([a,b],1);last.context.Fe.value=[b];last.confirm();
 assert.deepEqual(last.context.Fe.value,[b]);assert.equal(last.saves.length,0);assert.equal(last.warnings.length,1);
 const initialLast=harness([a]);assert.equal(initialLast.warnings.length,1);assert.equal(initialLast.saves.length,0);
 const pinned=harness([a,{...b,children:[{type:'folder',children:[{id:'ddli-desktop-official'}]}]}],1);
 pinned.confirm();assert.equal(pinned.context.Fe.value.length,2);assert.equal(pinned.saves.length,0);
});
