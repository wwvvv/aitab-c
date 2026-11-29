import test from 'node:test';
import assert from 'node:assert/strict';
import {addFontDisplaySwap,optimizeDesktopFontDelivery,optimizeObservedDesktopMedia} from './desktop-media.mjs';
import sharp from '../source/webos/ddli-lite/node_modules/sharp/lib/index.js';

test('font stylesheet gets swap on each face without mutating unrelated rules',()=>{
  const css='@font-face { font-family: test; src: url(a.woff); }\n.x { color: red }';
  assert.equal(addFontDisplaySwap(css),'@font-face { font-family: test; src: url(a.woff);     font-display: swap;\n}\n.x { color: red }');
  assert.equal(addFontDisplaySwap('@font-face { font-display: optional; }'),'@font-face { font-display: optional; }');
});

test('font optimization returns a separate map and leaves original bytes intact',()=>{
 const original=Buffer.from('@font-face { font-family: HarmonyOS_Sans; src: url("./HarmonyOS_Sans.woff"); }');
 const assets=new Map([['/webfont/index.css',original],['/other.css',Buffer.from('unchanged')]]);
 const result=optimizeDesktopFontDelivery(assets);
 assert.notEqual(result,assets);assert.equal(assets.get('/webfont/index.css'),original);
 assert.match(result.get('/webfont/index.css').toString(),/font-display: swap/);
 assert.equal(result.get('/other.css').toString(),'unchanged');
});

test('only known lossless-needing PNG images are converted and originals retained',async()=>{
 const png=await sharp({create:{width:128,height:128,channels:4,background:{r:255,g:0,b:0,alpha:0.5}}}).png().toBuffer();
 const url='/aitab-assets/7c6a597b82c6d7448192abcebd9efdd1.png';
 const untouched='/aitab-assets/unknown.png';
 const assets=new Map([[url,png],[untouched,png]]);
 const {assets:result,report}=await optimizeObservedDesktopMedia(assets);
 assert.equal(assets.size,2);assert.equal(result.get(url),png);assert.equal(result.has(untouched+'.webp'),false);
 assert.equal(report.length,1);assert.equal(report[0].alpha,true);
 assert.equal((await sharp(result.get(report[0].output)).metadata()).format,'webp');
});
