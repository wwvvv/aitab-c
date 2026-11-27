import test from 'node:test';
import assert from 'node:assert/strict';
import {buildAppCenterItems,sortAppCenterItems,isItemInstalled,isAvailableWidget,previewMedia,coverFor,visibleCover,pixelColor,coverGradient,itemCoverGradient} from '../src/app-center-listing.mjs';
import {collectAppCenterComponents} from '../src/app-center-contract.mjs';
const catalog=[{id:'web-a',name:'A',is_live:true}];
const widgets=[{_id:'a'.repeat(24),name:'阅读',component:'reader',categorys:['efficiency','tool']},{_id:'b'.repeat(24),name:'日历',component:'calendar',categorys:['tool']},{_id:'c'.repeat(24),name:'图库',component:'gallery',categorys:['tool']}];
test('listing omits historical web and remote iframe apps, retaining local widgets',()=>{
 const remote=['imgCompress','timestamp','chinaedu','qwertyLearner','encryptionTools','colorAvatar','relationship','webGradients','ip','uppercase','xiayigejiaqi','multiavatar'];
 const unavailable=remote.map((component,i)=>({_id:i.toString(16).repeat(24),name:component,component}));
 unavailable.push({_id:'d'.repeat(24),name:'other iframe',component:'other',iframeSrc:'https://example.test/'});
 const items=buildAppCenterItems({catalog,widgets:[...widgets,...unavailable]});
 assert.deepEqual(items.map(x=>x.key),widgets.map(row=>'widget-'+row._id));
 assert.ok(unavailable.every(row=>!isAvailableWidget(row)));
 assert.deepEqual(items[0].tags,['productivity','utility']);
 assert.equal(items[0].row,widgets[0]);
 assert.equal(isAvailableWidget({component:'reader',iframeSrc:'/lightread/'}),true);
 assert.equal(isAvailableWidget({component:'custom',iframeSrc:'//example.test/'}),false);
 assert.equal(isAvailableWidget({component:'custom',iframeSrc:'/\t/example.test/'}),false);
 assert.equal(isAvailableWidget({component:'games'}),false);
 assert.equal(isAvailableWidget({component:'reader',iframeSrc:0}),false);
 assert.equal(isAvailableWidget({component:'imgCompress',iframeSrc:'/local/'}),true);
 assert.deepEqual(sortAppCenterItems(items,'latest').map(x=>x.name),['阅读','日历','图库']);
});
test('native recommendations follow the current public catalog',()=>{
 const row={...widgets[0],recommended:true};
 assert.equal(buildAppCenterItems({widgets:[row]})[0].featured,true);
 assert.equal(buildAppCenterItems({widgets:[{...row,recommended:false}]})[0].featured,false);
});
test('popularity uses cumulative additions with stable latest tie breakers',()=>{
 const items=buildAppCenterItems({widgets:widgets.slice(0,2)}),before=[...items];
 const a=items[0].key,b=items[1].key;
 const stats={items:{[a]:{adds:9,ratingCount:2,ratingAverage:4},[b]:{adds:2,ratingCount:1,ratingAverage:5}}};
 assert.deepEqual(sortAppCenterItems(items,'hot',stats).map(x=>x.name),['阅读','日历']);
 stats.items[b]={adds:9,ratingCount:0,ratingAverage:0};
 assert.deepEqual(sortAppCenterItems(items,'hot',stats).map(x=>x.name),['阅读','日历']);
 assert.deepEqual(items,before);
 assert.throws(()=>sortAppCenterItems(items,'unsupported'),/INVALID/);
});
test('native installed status spans groups and folders',()=>{
 const [item]=buildAppCenterItems({widgets:[widgets[0]]});
 const nested={children:[{component:'reader'}]},groups=[{children:[{component:'reader'}]},{children:[nested,{component:'appcenterapp'}]}];
 assert.equal(isItemInstalled(item,new Set(),collectAppCenterComponents(groups)),true);
 groups[0].children=[]; nested.children=[];
 assert.equal(isItemInstalled(item,new Set(),collectAppCenterComponents(groups)),false);
 assert.deepEqual(collectAppCenterComponents(null),new Set());
});

test('preview images take precedence over legacy covers and leave remaining media available',()=>{
 const row={...widgets[0],src:'/icon.png',cover_image:'/ddli.cn/app-covers/reader.svg',media:['/icon.png','/ddli.cn/app-covers/reader.svg','https://youtu.be/abcdefghijk','/first.png','/second.png']};
 const [item]=buildAppCenterItems({widgets:[row]});
 assert.equal(item.cover,'/first.png');
 assert.deepEqual(previewMedia(row,row.src),['/first.png','/second.png']);
 assert.equal(visibleCover(item,{}),'/first.png');
 assert.equal(visibleCover(item,{'/first.png':true}),'/ddli.cn/app-covers/reader.webp');
 assert.equal(visibleCover(item,{'/first.png':true,'/ddli.cn/app-covers/reader.webp':true}),'');
 assert.ok(item.media.includes('/second.png'));
 assert.ok(!item.media.includes('/ddli.cn/app-covers/reader.svg'));
 const cleared={...row,media:[]};
 assert.equal(buildAppCenterItems({widgets:[cleared]})[0].cover,'');
 assert.equal(coverFor(cleared,row.src,{}),'/ddli.cn/app-covers/reader.webp');
 assert.equal(coverFor({...cleared,media:['/new.png']},row.src,{}),'/new.png');
 assert.equal(buildAppCenterItems({widgets:[{...row,media:[],screenshots:['/screen.webp']} ]})[0].cover,'/screen.webp');
 assert.deepEqual(previewMedia({cover:'/real-preview.png',cover_image:'/real-preview.png',media:['/real-preview.png']}),['/real-preview.png']);
 assert.deepEqual(previewMedia({media:['/__ddli/app-covers/reader.svg','/__ddli/app-icons/reader.svg','/real.png']}),['/real.png']);
 assert.deepEqual(buildAppCenterItems({widgets:[{...row,media:['/__ddli/app-covers/reader.svg','/__ddli/app-icons/reader.svg','/ddli.cn/app-icons/reader.webp','/real.png']} ]})[0].media,['/real.png']);
});
test('sampled icon colors determine gradients and a changed icon gets its own color',async()=>{
 const oldWindow=globalThis.window,oldDocument=globalThis.document,oldImage=globalThis.Image;
 let requests=0;
 globalThis.window={location:{href:'https://example.test/',origin:'https://example.test'}};
 globalThis.Image=class {set src(value){requests++;this.url=value;queueMicrotask(()=>this.onload());}};
 globalThis.document={createElement:()=>({getContext:()=>({drawImage(image){this.image=image;},getImageData(){return {data:this.image.url.endsWith('blue.png')?[0,0,240,255,0,0,240,255]:[240,0,0,255,240,0,0,255]};}})})};
 try {
  const owner={coverColors:{}};
  assert.equal(itemCoverGradient(owner,'/red.png'),coverGradient(null));
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(itemCoverGradient(owner,'/red.png'),coverGradient([240,0,0]));
  assert.equal(itemCoverGradient(owner,'/blue.png'),coverGradient(null));
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(itemCoverGradient(owner,'/blue.png'),coverGradient([0,0,240]));
  itemCoverGradient(owner,'/red.png');
  assert.equal(requests,2);
  assert.deepEqual(pixelColor([10,20,30,0]),null);
  assert.deepEqual(pixelColor([248,235,213,255,248,235,213,255,16,170,76,255]),[16,170,76]);
 } finally {globalThis.window=oldWindow;globalThis.document=oldDocument;globalThis.Image=oldImage;}
});

