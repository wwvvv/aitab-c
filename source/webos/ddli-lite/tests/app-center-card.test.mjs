import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const widgets=[
 {_id:'f'.repeat(24),component:'notes',name:'Not recommended',recommended:false},
 ...['Reader','Clock','Tomato','Calendar','Weather'].map((name,index)=>({_id:String(index).repeat(24),component:['reader','clock','tomato','calendar','weather'][index],name,recommended:true})),
];
const source=await readFile(new URL('../src/browser/app-center-card.mjs',import.meta.url),'utf8');
const loaded=source.replace(/^import .*;$/gm,line=>{
 if(line.includes('vendor-vue-'))return 'const h=(tag,props,children)=>({tag,props,children});';
 if(line.includes('vendor-element-plus-'))return 'const ElCarousel="Carousel",ElCarouselItem="Slide";';
 if(line.includes('app-center-catalog-store.mjs'))return 'export const appCenterCatalogState='+JSON.stringify({widgets})+';';
 if(line.includes('app-center-listing.mjs'))return 'import {buildAppCenterItems,itemCoverGradient,visibleCover} from '+JSON.stringify(new URL('../src/app-center-listing.mjs',import.meta.url).href)+';';
 if(line.includes('app-center-theme.mjs'))return 'const appCenterThemeCss="";';
 if(line.includes('desktop-icon.mjs'))return 'const DesktopIcon="AdaptiveDesktopIcon";';
 throw Error('Unmapped browser import: '+line);
});
const {default:card,appCenterCatalogState}=await import('data:text/javascript;base64,'+Buffer.from(loaded).toString('base64'));
function flatten(node){
 if(node==null)return [];
 if(Array.isArray(node))return node.flatMap(flatten);
 if(typeof node!=='object')return [node];
 const children=typeof node.children?.default==='function'?node.children.default():node.children;
 return [node,...flatten(children)];
}
for(const size of ['1x2','2x1','2x2','2x4'])test(size+' widget presents only three apps without recommendation labels',()=>{
 const tree=flatten(card.render.call({size,failedImages:{},coverColors:{},...card.methods}));
 assert.deepEqual(tree.filter(node=>node?.tag==='Slide').map(node=>node.props.key),['widget-'+'0'.repeat(24),'widget-'+'1'.repeat(24),'widget-'+'2'.repeat(24)]);
 const text=tree.filter(node=>typeof node==='string').join(' ');
 assert.doesNotMatch(text,/精选|推荐|Not recommended|Calendar|Weather/);
 for(const name of ['Reader','Clock','Tomato'])assert.ok(text.includes(name));
});
for(const size of ['2x2','2x4'])test(size+' cover falls back from preview to generated artwork to gradient',()=>{
 const reader=appCenterCatalogState.widgets[1],owner={size,failedImages:{},coverColors:{},...card.methods};
 reader.media=['/reader-preview.png'];
 try{
  const cover=()=>flatten(card.render.call(owner)).find(node=>node?.tag==='img'&&node.props.src?.includes('reader'));
  let image=cover();
  assert.equal(image.props.src,'/reader-preview.png');
  image.props.onError();
  image=cover();
  assert.equal(image.props.src,'/ddli.cn/app-covers/reader.webp');
  image.props.onError();
  assert.equal(cover(),undefined);
  reader.media=[];
  owner.failedImages={};
  assert.equal(cover().props.src,'/ddli.cn/app-covers/reader.webp');
 }finally{delete reader.media;}
});
