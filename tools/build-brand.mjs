import {writeFile,mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {projectBrandIcon as svg} from '../source/webos/ddli-lite/src/project-brand.mjs';
import sharp from '../source/webos/ddli-lite/node_modules/sharp/lib/index.js';
const require=createRequire(new URL('../source/workers/package.json',import.meta.url));
const {Resvg}=require('@resvg/resvg-js');
const output=new URL('../artifacts/branding/',import.meta.url);await mkdir(output,{recursive:true});
await writeFile(new URL('aitab.svg',output),svg);
const pngs=new Map();
for(const size of [16,32,48,64,128,180,192,256,512]){const png=new Resvg(svg,{fitTo:{mode:'width',value:size}}).render().asPng();pngs.set(size,png);await writeFile(new URL('aitab-'+size+'.png',output),png);}
await writeFile(new URL('aitab-64.webp',output),await sharp(pngs.get(64)).webp({quality:90}).toBuffer());
const sizes=[16,32,48,256],header=Buffer.alloc(6+16*sizes.length);header.writeUInt16LE(1,2);header.writeUInt16LE(sizes.length,4);let offset=header.length;
for(const[i,size]of sizes.entries()){const start=6+16*i,png=pngs.get(size);header[start]=size%256;header[start+1]=size%256;header.writeUInt16LE(1,start+4);header.writeUInt16LE(32,start+6);header.writeUInt32LE(png.length,start+8);header.writeUInt32LE(offset,start+12);offset+=png.length;}
await writeFile(new URL('favicon.ico',output),Buffer.concat([header,...sizes.map(size=>pngs.get(size))]));
console.log(JSON.stringify({built:true,source:'source/branding/AiTab-Folded-Cat.original.svg',palette:{foreground:'#ffffff',background:['#6487FF','#3554D8'],inline:'currentColor'},pngSizes:[...pngs.keys()],icoSizes:sizes,symbolGeometry:'unchanged',output:'artifacts/branding'}));
