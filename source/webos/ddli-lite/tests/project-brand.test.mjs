import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {projectBrandIcon,projectBrandMark,projectSettingsAboutIcon,projectBrandAssets} from '../src/project-brand.mjs';
const require=createRequire(new URL('../../../workers/package.json',import.meta.url));
const {Resvg}=require('@resvg/resvg-js');
function luminance(rgb){const c=rgb.map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;});return c[0]*.2126+c[1]*.7152+c[2]*.0722;}
function contrast(a,b){const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
function sample(pixels,size,x,y){const offset=(Math.floor(y*size)*size+Math.floor(x*size))*4;return [...pixels.subarray(offset,offset+3)];}

test('application cat remains distinguishable inside its tile on blue, light and dark surfaces',()=>{
 for(const size of [16,32,192])for(const background of ['#1890ff','#ffffff','#1e1e1e']){
  const {pixels}=new Resvg(projectBrandIcon,{background,fitTo:{mode:'width',value:size}}).render();
  const face=sample(pixels,size,.5,.5),tile=sample(pixels,size,.5,.08);
  assert.ok(contrast(face,tile)>=3,`${size}px cat lost contrast on ${background}`);
 }
});

test('inline cat has visible eyes and adapts to its surrounding foreground color',()=>{
 for(const [foreground,background] of [['#222222','#ffffff'],['#efefef','#1e1e1e']]){
  const svg=projectBrandMark.replace('<svg ',`<svg style="color:${foreground}" `),size=192;
  const {pixels}=new Resvg(svg,{background,fitTo:{mode:'width',value:size}}).render();
  const face=sample(pixels,size,.5,.59),eye=sample(pixels,size,.355,.59);
  assert.ok(contrast(face,eye)>=7,`cat or eye cutout disappeared on ${background}`);
 }
});

test('settings about icon renders as a transparent white glyph on dark #313131 tile',()=>{
 const size=24,{pixels}=new Resvg(projectSettingsAboutIcon,{fitTo:{mode:'width',value:size}}).render();
 assert.equal(pixels[3],0,'corner must remain transparent so .item-icon background shows through');
 const onTile=new Resvg(projectSettingsAboutIcon,{background:'#313131',fitTo:{mode:'width',value:size}}).render().pixels;
 const face=sample(onTile,size,.5,.56),eye=sample(onTile,size,.39,.56);
 assert.ok(contrast(face,eye)>=7,'settings about glyph lost eye cutout contrast on #313131');
});

test('legacy browser icon paths serve the same AiTab assets',async()=>{
 const assets=await projectBrandAssets();
 for(const path of ['/icon/logo.svg','/icon/logo2.svg','/logo/logo.svg','/favicon.svg'])
  assert.deepEqual(assets.get(path),assets.get('/ddli.cn/brand/aitab.svg'),path);
 assert.deepEqual(assets.get('/icon/edge.ico'),assets.get('/favicon.ico'));
 assert.deepEqual(assets.get('/icon/icon_192.png'),assets.get('/ddli.cn/brand/aitab-192.png'));
 assert.deepEqual(assets.get('/setting/icon_about.svg'),Buffer.from(projectSettingsAboutIcon));
});
