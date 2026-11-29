import test from 'node:test';
import assert from 'node:assert/strict';
import {retireMiniGamesDesktop,retireMiniGamesNav} from '../src/app-center-games-cutover.mjs';
import {appCenterCatalog} from '../src/app-center-catalog.mjs';
import {resolveAppCenterTarget} from '../src/app-center-contract.mjs';
import {createTemplate} from '../src/template.mjs';

const desktop=children=>({schemaVersion:1,navConfig:[{id:'group',name:'桌面',children}],baseConfig:{theme:'dark'},unionConfig:[{source:'unchanged'}]});
test('retiring a hub preserves identity, layout, unrelated settings and nested folder order without mutating input',()=>{
 const other={id:'clock',component:'clock',type:'component',size:'2x2',config:{zone:'UTC'}};
 const hub={id:'hub',component:'games',type:'component',name:'小游戏',size:'2x4',pos:{x:2,y:3},view:4};
 const original=desktop([other,{id:'folder',type:'folder',children:[hub,other]}]),snapshot=structuredClone(original);
 const result=retireMiniGamesDesktop(original),converted=result.navConfig[0].children[1].children[0];
 assert.equal(converted.component,'appcenter');assert.equal(converted.id,'hub');assert.equal(converted.size,'2x4');assert.deepEqual(converted.pos,{x:2,y:3});assert.equal(converted.view,4);
 assert.equal(result.navConfig[0].children[0],other);assert.equal(result.baseConfig,original.baseConfig);assert.equal(result.unionConfig,original.unionConfig);
 assert.deepEqual(original,snapshot);assert.equal(retireMiniGamesDesktop(result),result);
 assert.equal(retireMiniGamesDesktop(desktop([other])).navConfig[0].children[0],other);
 assert.equal(retireMiniGamesNav(null),null);
});
test('old imported games become App Center cards without changing personal bookmarks',()=>{
 const game={id:'web-28c6f3c6e1460a3132887cff',url:'https://example.test/old-location',name:'2048'};
 const original=desktop([{id:'selected',component:'games',config:{appId:game.id},type:'component',size:'1x1',link:game.url,title:game.name,bgColor:'old',color:'old'},
  {id:'custom',component:'games',type:'component',size:'1x1',name:'私人游戏',link:'https://example.test/personal-game',src:'icon'}]);
 const [selected,custom]=retireMiniGamesDesktop(original).navConfig[0].children;
 assert.equal(selected.component,'appcenter');assert.equal(resolveAppCenterTarget(selected,appCenterCatalog),null);assert.equal(selected.id,'selected');assert.equal(selected.link,undefined);assert.equal(selected.bgColor,undefined);
 assert.equal(custom.component,undefined);assert.equal(custom.type,'icon');assert.equal(custom.url,'https://example.test/personal-game');assert.equal(custom.name,'私人游戏');assert.equal(custom.src,'icon');
});
test('a previously converted imported game keeps its desktop slot but no longer launches the game',()=>{
 const game={id:'web-28c6f3c6e1460a3132887cff'};
 const card={id:'game',type:'component',component:'appcenterapp',pos:'4:1,1',config:{appId:game.id}};
 const [next]=retireMiniGamesNav([card]);
 assert.equal(next.component,'appcenter');assert.equal(next.id,card.id);assert.equal(next.pos,card.pos);assert.deepEqual(next.config,{});
});
test('the independent 2020 game retains its catalog identity and desktop card',()=>{
 const game=appCenterCatalog.find(row=>row.url==='https://2020game.io/');
 const cards=[{component:'appcenterapp',config:{appId:game.id}}];
 assert.equal(retireMiniGamesNav(cards),cards);
});
test('published and reset templates expose no retired component and hash the canonical desktop',async()=>{
 const old=desktop([{id:'hub',type:'component',component:'games',size:'1x1'}]);
 const current=createTemplate(old),canonical=createTemplate(retireMiniGamesDesktop(old));
 assert.equal(current.snapshot().contentHash,canonical.snapshot().contentHash);
 const result=await current.handle(new Request('https://example.test/catalog/desktop-template')).json();
 assert.equal(result.data.navConfig[0].children[0].component,'appcenter');assert.equal(old.navConfig[0].children[0].component,'games');
});
