// Crop the selected GPT Image poster atlases; no procedural substitute artwork.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import sharp from '../source/webos/ddli-lite/node_modules/sharp/lib/index.js';
import {nativeIconComponents} from '../source/webos/ddli-lite/src/app-icons.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const out=path.join(root,'artifacts/native-covers');
const source=JSON.parse(await readFile(path.join(out,'sources.json'),'utf8'));
if(source.provider!=='openai-codex'||source.model!=='gpt-image-2-codex'||source.atlases?.length!==8)throw Error('Unexpected poster provenance');
const covers={},seen=new Set(),sha=bytes=>createHash('sha256').update(bytes).digest('hex');
await mkdir(path.join(out,'review'),{recursive:true});
for(const atlas of source.atlases){
 if(!/^atlas-\d{2}\.webp$/.test(atlas.file)||atlas.components?.length!==4)throw Error('Invalid source atlas');
 const bytes=await readFile(path.join(out,'sources',atlas.file));
 const meta=await sharp(bytes).metadata();
 if(meta.width!==1536||meta.height!==1024)throw Error('Unexpected atlas dimensions: '+atlas.file);
 for(let index=0;index<4;index++){
  const component=atlas.components[index];
  if(!nativeIconComponents.includes(component)||seen.has(component))throw Error('Invalid or repeated application: '+component);
  seen.add(component);
  // Preserve every UI card: scale the full tile and extend its quiet left edge.
  const crop={left:(index%2)*768,top:Math.floor(index/2)*512,width:768,height:512};
  const file=component+'.webp';
  const image=await sharp(bytes).extract(crop).resize(648,432).extend({left:120,top:0,right:0,bottom:0,extendWith:'copy'}).webp({quality:92}).toBuffer();
  await writeFile(path.join(out,file),image);
  covers[component]={file,sha256:sha(image),width:768,height:432,source:atlas.file,sourceSha256:sha(bytes),quadrant:index,crop,presentation:{scaledWidth:648,scaledHeight:432,leftExtension:120,extendWith:'copy'}};
 }
}
if(seen.size!==nativeIconComponents.length)throw Error('Incomplete application covers');
await writeFile(path.join(out,'manifest.json'),JSON.stringify({provider:source.provider,model:source.model,transport:source.transport,design:source.design,covers},null,2)+'\n');
const entries=Object.entries(covers);
for(let page=0;page<2;page++){
 const tiles=await Promise.all(entries.slice(page*16,(page+1)*16).map(async([component,entry],index)=>({input:await sharp(path.join(out,entry.file)).resize(320,180).toBuffer(),left:(index%4)*328+4,top:Math.floor(index/4)*188+4})));
 await sharp({create:{width:1312,height:752,channels:4,background:'#cccccc'}}).composite(tiles).png().toFile(path.join(out,'review','sheet-'+(page+1)+'.png'));
}
console.log(JSON.stringify({built:true,applications:seen.size,provider:source.provider,model:source.model,dimensions:'768x432',output:'artifacts/native-covers',design:'Product UI feature posters, not exact screenshots'}));
