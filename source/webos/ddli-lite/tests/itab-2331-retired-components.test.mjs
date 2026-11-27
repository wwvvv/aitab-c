import test from 'node:test';
import assert from 'node:assert/strict';
import {adaptRetiredRegistry} from '../src/itab-2331-retired-components.mjs';

test('last, first, sole and absent entries preserve usable map and lazy factories',()=>{
 const mapPath='/chunks/staleAssetReload.lazy-DfOSkU9D.js';
 const lazyPath='/chunks/index-DVIbFOB3.js';
 const mapKey=id=>JSON.stringify('./app/'+id+'/icon/icon.vue');
 const lazyKey=id=>JSON.stringify('./app/'+id+'/index.vue');
 const adapt=(path,source)=>adaptRetiredRegistry(path,Buffer.from(source)).toString();
 for(const source of [
  `{${mapKey('games')}:old,${mapKey('calendar')}:keep}`,
  `{${mapKey('calendar')}:keep,${mapKey('games')}:old}`,
  `{${mapKey('calendar')}:keep}`,
 ]){
  const object=Function('old','keep','return '+adapt(mapPath,source))('removed','retained');
  assert.deepEqual(Object.values(object),['retained']);
 }
 assert.deepEqual(Function('old','return '+adapt(mapPath,`{${mapKey('games')}:old}`))('removed'),{});
 const lazy=`${lazyKey('games')}:()=>load(()=>import("./old.js"),__vite__mapDeps([]))`;
 const survivor=`${lazyKey('calendar')}:()=>load(()=>import("./keep.js"),__vite__mapDeps([1]))`;
 for(const source of [`{${lazy},${survivor}}`,`{${survivor},${lazy}}`]){
  const object=Function('load','__vite__mapDeps','return '+adapt(lazyPath,source))((factory,deps)=>deps,ids=>ids);
  assert.deepEqual(Object.keys(object),['./app/calendar/index.vue']);
  assert.deepEqual(object['./app/calendar/index.vue'](),[1]);
 }
 assert.deepEqual(Function('load','__vite__mapDeps','return '+adapt(lazyPath,`{${lazy}}`))(()=>{},()=>{}),{});
});

test('retirement rejects ambiguous or changed registered entries and unknown paths',()=>{
 const path='/chunks/staleAssetReload.lazy-DfOSkU9D.js';
 const seam='"./app/games/icon/icon.vue":';
 assert.throws(()=>adaptRetiredRegistry(path,Buffer.from(`{${seam}old,${seam}old}`)),/RETIRED_REGISTRY_CHANGED/);
 assert.throws(()=>adaptRetiredRegistry(path,Buffer.from(`{${seam}!}`)),/RETIRED_REGISTRY_CHANGED/);
 assert.throws(()=>adaptRetiredRegistry('/chunks/unknown.js',Buffer.from('')),/RETIRED_REGISTRY_PATH/);
 assert.throws(()=>adaptRetiredRegistry('toString',Buffer.from('')),/RETIRED_REGISTRY_PATH/);
});
