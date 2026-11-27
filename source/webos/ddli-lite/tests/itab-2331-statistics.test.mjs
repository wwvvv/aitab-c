import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import * as adapters from '../src/itab-2331-sync.mjs';
const original=await readFile(new URL('../../../vendor/itab-2.3.31/chunks/statistics-CJAFK6eX.js',import.meta.url));
async function initialize(source){
 const engines=[{key:'baidu',title:'百度',href:'https://www.baidu.com/s?wd='},{key:'360',title:'360搜索',href:'https://www.so.com/s?q='},{key:'bing',title:'必应',href:'https://www.bing.com/search?q='},{key:'custom',href:'https://example.com/search?q='}];
 const cache=new Map([['bdRodomTn',1]]),modes=[];
 const context=vm.createContext({u:{value:{searchEngine:engines}},t:{get:k=>cache.get(k),set:(k,v)=>cache.set(k,v)},a:{get:async()=>null,set(){}},r:()=> 'synthetic',n:value=>modes.push(value),i:()=>({then:callback=>callback({data:{tn:'upstream-replacement',so360:'https://example.com/upstream360?q=',bing:'https://example.com/upstreambing?q=',custom:'https://example.com/unexpected?q=',fanyi:'https://example.com/translate?query=%s',noteV2:true}})})});
 const start=source.indexOf('m=async()=>{'),end=source.indexOf(',p="ga-session"',start);assert.ok(start>0&&end>start);
 const fn=vm.runInContext('('+source.slice(start+2,end)+')',context);
 const before=structuredClone(engines);await fn();return {before,engines,modes,cache};
}
test('remote initialization must not rewrite saved search engine URLs',async()=>{
 const legacy=await initialize(original.toString());assert.notDeepEqual(legacy.engines,legacy.before,'Reproduce original silent overwrite');
 assert.equal(typeof adapters.adaptItabStatisticsModule,'function');
 const value=await initialize(adapters.adaptItabStatisticsModule(original).toString());
 assert.deepEqual(value.engines,value.before);
 assert.deepEqual(value.modes,[true]);assert.equal(value.cache.get('app-fanyi'),'https://example.com/translate?query=%s');
});
test('statistics adaptation is pinned to the exact original and keeps valid module syntax',()=>{
 assert.equal(typeof adapters.adaptItabStatisticsModule,'function');
 assert.throws(()=>adapters.adaptItabStatisticsModule(Buffer.from('changed')),/ITAB_STATISTICS_MODULE_CHANGED/);
 assert.equal(spawnSync(process.execPath,['--check','--input-type=module'],{input:adapters.adaptItabStatisticsModule(original),encoding:'utf8'}).status,0);
});
