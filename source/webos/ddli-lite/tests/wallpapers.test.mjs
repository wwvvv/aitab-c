import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseWallpaper,parseWallpaperQuery,wallpaperCategories} from '../src/wallpaper-contract.mjs';
import {adaptItabWallpaperPanel} from '../src/itab-2331-wallpapers.mjs';
import {createPublic} from '../src/public.mjs';
const value={name:'',raw:'https://files.itab.link/x.jpg?x-oss-process=image/resize,w_2560',thumb:'',categories:['nature','art'],published:false};
test('wallpaper fields preserve original URL parameters and multiple categories',()=>{
 assert.deepEqual(parseWallpaper(value),value);assert.equal(wallpaperCategories.length,9);
 for(const v of [{...value,raw:'javascript:1'},{...value,categories:['nature','nature']},{...value,categories:['unknown']},{...value,hotRank:1},{...value,published:1}])assert.throws(()=>parseWallpaper(v),{status:400});
 assert.deepEqual(parseWallpaper({...value,categories:[]}).categories,[]);
});
test('wallpaper list defaults to native 16 and admin 20 with bounded filters',()=>{
 assert.equal(parseWallpaperQuery().size,16);assert.equal(parseWallpaperQuery(undefined,true).size,20);
 for(const q of ['size=101','category=invalid','sortKey=invalid','page=0','_t=foo'])assert.throws(()=>parseWallpaperQuery(new URLSearchParams(q)),{status:400});
 assert.equal(parseWallpaperQuery(new URLSearchParams('sortKey=random&_t=1793609407159')).seed,'1793609407159');
});
test('wallpaper adapter preserves original rendered UI and other providers',async()=>{
 const original=await readFile(new URL('../../../vendor/itab-2.3.31/chunks/index-CEPrUn3D.js',import.meta.url));
 const before=original.toString(),after=adaptItabWallpaperPanel(original).toString();
 assert.throws(()=>adaptItabWallpaperPanel(Buffer.from('changed')),/CHANGED/);
 assert.ok(after.includes('url:"wallpaper/list",params:D(l),cache:!1'));
 assert.ok(after.includes('"random"===l.sortKey?l._t=Date.now():delete l._t'));
 assert.equal(after.slice(after.indexOf('to={class:"w-full h-full"}'),after.indexOf('Ho=le(Object.assign(Uo')),before.slice(before.indexOf('to={class:"w-full h-full"}'),before.indexOf('Ho=le(Object.assign(Uo')));
 assert.deepEqual([...after.matchAll(/class:"[^"]*"/g)].map(m=>m[0]),[...before.matchAll(/class:"[^"]*"/g)].map(m=>m[0]));
 assert.ok(!after.includes('t.set(lo,a,432e6)'));
});
test('栗次元 replaces cached Wallhaven menus and remains available without a menu response',async()=>{
 const original=await readFile(new URL('../../../vendor/itab-2.3.31/chunks/index-CEPrUn3D.js',import.meta.url));
 const source=adaptItabWallpaperPanel(original).toString();
 const start=source.indexOf('function r(e){var r;let found=!1;');
 const end=source.indexOf('return async function(){let e="wallpaperCategory"',start);
 assert.ok(start>=0&&end>start);
 const menu={value:[]},state={source:'color'};
 const update=Function('o','a',source.slice(start,end)+';return r')(menu,state);
 update([{name:'Wallhaven',source:'Wallhaven',icon:'photo'},{name:'Bing',source:'bing'}]);
 assert.equal(menu.value.filter(item=>item.source==='wallhaven').length,1);
 assert.equal(menu.value.find(item=>item.source==='wallhaven').name,'栗次元');
 assert.ok(menu.value.some(item=>item.source==='bing'));
 update([{name:'Wallhaven',source:'wallhaven'},{name:'old',source:'Wallhaven'}]);
 assert.equal(menu.value.filter(item=>item.source==='wallhaven').length,1);
 update([]);assert.ok(menu.value.some(item=>item.name==='栗次元'&&item.source==='wallhaven'));
 assert.ok(source.includes('{name:"栗次元",source:"wallhaven",icon:"photo"}'));
});
test('栗次元 uses native image grid and uncached category pagination',async()=>{
 const original=await readFile(new URL('../../../vendor/itab-2.3.31/chunks/index-CEPrUn3D.js',import.meta.url));
 const source=adaptItabWallpaperPanel(original).toString();
 const panel=source.slice(source.indexOf('Je={__name:"wallhaven"'),source.indexOf('Ze={class:',source.indexOf('Je={__name:"wallhaven"')));
 assert.ok(panel.includes('["pc","bd","fj","lai","miku","mikump","moe","moemp","mp","tx","xhl","ys","ysmp"]'));
 assert.ok(panel.includes('i=T({category:"pc",page:1,size:24})'));
 assert.ok(panel.includes('i.category=e.id,l.value=o,a.value.reload(!0)'));
 assert.ok(panel.includes('url:"/wallpaper/alcy",params:D(i),cache:!1'));
 assert.ok(panel.includes('data:e,type:"1",src:e.raw,thumb:e.thumb'));
 assert.ok(!panel.includes('wallhavenCategory'));
 const select=Function('i','l','a','e','o','i.category=e.id,l.value=o,a.value.reload(!0)');
 const params={category:'pc',page:3,size:24},active={value:0},calls=[];
 select(params,active,{value:{reload:reset=>calls.push(reset)}},{id:'miku'},4);
 assert.equal(params.category,'miku');assert.equal(active.value,4);assert.deepEqual(calls,[true]);
});
test('public catalog dispatch retains native categories route and rejects invalid requests without fetching upstream',async()=>{
 const calls=[],wallpapers={categories:()=>({code:200,data:wallpaperCategories}),listPublic:async q=>{calls.push(q.toString());return {code:200,data:[]};},random:()=>({code:200,data:'',thumb:''})};
 const p=createPublic({origin:'http://127.0.0.1:18149',wallpapers,fetchImpl:()=>{throw Error('No upstream');}});
 const get=(path,method='GET')=>p.handle(new Request('http://127.0.0.1:18149'+path,{method}));
 assert.equal((await get('/wallpaper/main-category')).status,200);
 assert.equal((await get('/wallpaper/list?category=nature')).status,200);assert.equal(calls.length,1);
 assert.equal((await get('/wallpaper/list?category=bad')).status,400);assert.equal(calls.length,1);
 assert.equal((await get('/wallpaper/list','POST')).status,405);
 assert.equal((await get('/wallpaper/main-category?token=x')).status,400);
});

