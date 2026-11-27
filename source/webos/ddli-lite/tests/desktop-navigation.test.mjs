import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeDragAction} from '../src/browser/desktop-navigation.mjs';
import {paginateDesktopGroups} from '../src/browser/desktop-paging.mjs';
import {readFile} from 'node:fs/promises';

// Execute only the real, self-contained GridStore class from the pinned bundle.
const source=await readFile(new URL('../../../vendor/itab-2.3.31/chunks/stocksCache-Bg9B71aN.js',import.meta.url),'utf8');
const start=source.indexOf('class P{'),end=source.indexOf('const R=',start);
const Grid=new Function('i','return ('+source.slice(start,end)+')')((object,key,value)=>Object.defineProperty(object,key,{value,writable:true,enumerable:true,configurable:true}));

test('long groups fill whole horizontal pages without splitting or losing widgets',()=>{
 const groups=[{id:'home',name:'主页',children:[{id:'weather',size:'2x2'},{id:'wide',size:'2x4'},{id:'a',size:'1x1'},{id:'b',size:'1x1'},{id:'notes',size:'2x2'}]}],before=structuredClone(groups);
 const result=paginateDesktopGroups(groups,4,2,Grid),entries=[...result.layouts.get('home').entries.values()];
 assert.deepEqual(result.pages.map(page=>page.page),[0,1,2]);assert.equal(entries.find(row=>row.id==='wide').page,1);
 assert.deepEqual(entries.map(row=>row.id),groups[0].children.map(row=>row.id));
 for(const entry of entries){
  assert.ok(entry.x>=1&&entry.x+entry.w-1<=4&&entry.y>=1&&entry.y+entry.h-1<=2);
  for(const other of entries)if(entry!==other&&entry.page===other.page)assert.ok(entry.x+entry.w<=other.x||other.x+other.w<=entry.x||entry.y+entry.h<=other.y||other.y+other.h<=entry.y);
 }
 assert.deepEqual(groups,before);
});
test('free-layout dimensions are respected without rewriting saved desktop positions',()=>{
 const groups=[{id:1,name:'free',children:[{id:7,size:'1x1',pos:{w:3,h:2,x:9,y:8}}]}],before=structuredClone(groups);
 const result=paginateDesktopGroups(groups,4,3,Grid,true),entry=result.layouts.get('1').entries.get('7');
 assert.deepEqual([entry.w,entry.h,entry.x,entry.y],[3,2,1,1]);assert.deepEqual(groups,before);
});
test('empty groups remain addressable and a wide widget fits a narrow page',()=>{
 const result=paginateDesktopGroups([{id:'empty',name:'empty',children:[]},{id:'narrow',name:'narrow',children:[{id:'wide',size:'2x4'}]}],3,2,Grid);
 assert.deepEqual(result.pages.map(row=>row.groupId),['empty','narrow']);
 assert.equal(result.layouts.get('narrow').entries.get('wide').w,3);
});
test('native drag hold follows each pointer instead of the initial screen size',()=>{
 const native={options:{drag:{hold:0,inertia:false}}},action={name:'drag'};
 assert.equal(nativeDragAction({pointerType:'touch'},{type:'pointerdown'},action,native),action);
 assert.equal(native.options.drag.hold,350);
 nativeDragAction({pointerType:'mouse'},{type:'pointerdown'},action,native);assert.equal(native.options.drag.hold,0);
 nativeDragAction({pointerType:'pen'},{type:'pointerdown'},action,native);assert.equal(native.options.drag.hold,350);
 nativeDragAction({},{type:'touchstart'},action,native);assert.equal(native.options.drag.hold,350);
 assert.equal(native.options.drag.inertia,false);
});
