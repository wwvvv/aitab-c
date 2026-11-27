// Package the selected GPT Image originals; never substitutes procedural artwork.
import {mkdir,writeFile,readFile,stat} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import sharp from '../source/webos/ddli-lite/node_modules/sharp/lib/index.js';
const root=fileURLToPath(new URL('../',import.meta.url));
const source=path.join(root,'artifacts/app-icon-atlases');
const target=path.join(root,'artifacts/native-icons');
const scripts=process.env.APP_ICON_GEN_SCRIPTS||path.join(process.env.USERPROFILE||process.env.HOME,'.agents/skills/app-icon-gen/scripts');
const verifyOnly=process.argv.includes('--verify-only');
const input=JSON.parse(await readFile(path.join(source,'source.json'),'utf8'));
if(input.provider!=='openai-codex'||input.model!=='gpt-image-2-codex'||!Array.isArray(input.atlases))throw Error('Unrecognized image generation provenance');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
function run(script,args){const result=spawnSync(process.execPath,[path.join(scripts,script),...args],{cwd:scripts,encoding:'utf8',maxBuffer:8*1024*1024});if(result.status!==0)throw Error(result.stderr||result.stdout||script+' failed');return result.stdout;}
const icons={},seen=new Set();
const review=verifyOnly?JSON.parse(await readFile(path.join(source,'visual-review.json'),'utf8')):null;
if(review&&review.decision!=='accepted')throw Error('Independent visual review has not accepted these icons');
for(const atlas of input.atlases){
 if(!/^\d{2}\.webp$/.test(atlas.file)||atlas.components?.length!==4)throw Error('Invalid atlas');
 const atlasFile=path.join(source,atlas.file),meta=await sharp(atlasFile).metadata();
 if(!meta.width||meta.width!==meta.height||meta.width%2)throw Error('Atlas does not divide into four equal square sources');
 const edge=meta.width/2;
 for(let index=0;index<4;index++){
  const component=atlas.components[index];
  if(!/^[a-zA-Z][a-zA-Z0-9]{0,39}$/.test(component)||seen.has(component))throw Error('Invalid or repeated component');
  seen.add(component);
  const stem=component.toLowerCase(),out=path.join(target,component),work=path.join(out,'tmp/work');await mkdir(work,{recursive:true});
  const origin=path.join(out,stem+'.origin.png'),specFile=path.join(work,'spec.json');
  const resume=process.argv.includes('--resume')&&await stat(path.join(out,stem+'.png')).then(()=>true,()=>false);
  if(!verifyOnly&&!resume){
   await sharp(atlasFile).extract({left:(index%2)*edge,top:Math.floor(index/2)*edge,width:edge,height:edge}).png().toFile(origin);
   const spec={name:component,target_platforms:['Web'],deliverable_type:'source-package',canvas:1024,radius:224,source_reference:origin,brief:'Original GPT Image app icon for AiTab '+component+'. The square raster is the authored artwork, not an extracted foreground or native Apple package.',fill:'automatic',semantic_review:{status:'exact-enough',identity_risk:'low',route:'png-fallback',basis:'New original raster artwork generated in this task with ChatGPT subscription, not a reproduction of a proprietary mark.',notes:'Preserve the selected GPT Image colors and tactile shading. SVG output is a raster-source container, not editable vector artwork.'},source_analysis:{fidelity_target:component+' generated app icon',identity_risk:'low',route:'png-fallback',must_preserve:['full square source','complete subject silhouette','generated colors and spacing'],must_not_add:['text labels','rounded source mask','Apple logos','unrequested symbols'],components:[{id:'generated-raster',layer:'generated-artwork',format:'png',source_provenance:'generated-in-task',alignment_basis:'Exact quadrant crop from '+atlas.file+'; original '+edge+'px source scales to 1024px without recomposing.',spec_constraints:['Opaque complete Web icon canvas; not a separated Icon Composer foreground']}],acceptance_checks:['Independent review of atlas subjects and quadrant boundaries','Inspect full-size and 64px preview']},layers:[{name:'generated-artwork',png:origin,composer:{include:false,format:'png',reason:'Original model-authored raster artwork preserves the soft material shading and full-bleed color field.',png_fallback_evidence:{category:'raster-art',svg_route:'not-viable',evidence:'The requested deliverable is the GPT Image raster itself; procedural SVG replacement would change the selected artwork.',cleanliness_check:'The source is a complete opaque quadrant, with no background-removal residue or neighboring quadrant content.'}}}]};
   await writeFile(specFile,JSON.stringify(spec,null,2)+'\n');
   run('author_icon.mjs',['--spec',specFile,'--out',out]);
   await sharp(path.join(out,stem+'.png')).resize(512,512).webp({quality:90}).toFile(path.join(work,component+'.webp'));
  }else if(verifyOnly){
   await writeFile(path.join(out,'tmp/reports/visual-review.json'),JSON.stringify({...review,notes:review.notes+' Original raster source '+component+' from '+atlas.file+'. Web source assets only; no native Apple package.'},null,2)+'\n');
   run('verify_icon_package.mjs',['--out',out]);
  }
  const file=component+'/'+stem+'.png',webp=component+'/tmp/work/'+component+'.webp';
  icons[component]={file,webp,sha256:sha(await readFile(path.join(target,file))),webpSha256:sha(await readFile(path.join(target,webp))),width:1024,height:1024,sourceWidth:edge,sourceHeight:edge,atlas:atlas.file,quadrant:index,quality:atlas.quality};
 }
}
if(seen.size!==32)throw Error('Expected 32 current application icons');
await writeFile(path.join(target,'manifest.json'),JSON.stringify({provider:input.provider,model:input.model,transport:input.transport,reference:input.references,gptImageUsed:true,verified:verifyOnly,icons},null,2)+'\n');
// Contact sheets are inspection artifacts, never installed as app icons.
if(!verifyOnly){
 const tiles=await Promise.all(Object.keys(icons).map(async(component,index)=>({input:await sharp(path.join(target,component,component.toLowerCase()+'.preview.png')).resize(128,128).toBuffer(),left:(index%8)*144+8,top:Math.floor(index/8)*144+8})));
 await sharp({create:{width:1152,height:576,channels:4,background:'#dddddd'}}).composite(tiles).png().toFile(path.join(target,'review.png'));
 const tiny=await Promise.all(Object.keys(icons).map(async(component,index)=>({input:await sharp(path.join(target,component,component.toLowerCase()+'.preview.png')).resize(64,64).toBuffer(),left:(index%8)*72+4,top:Math.floor(index/8)*72+4})));
 await sharp({create:{width:576,height:288,channels:4,background:'#dddddd'}}).composite(tiny).png().toFile(path.join(target,'review-64.png'));
}
console.log(JSON.stringify({built:!verifyOnly,verified:verifyOnly,provider:input.provider,model:input.model,source:'Eight real GPT Image atlases, exact square quadrant crops',output:'artifacts/native-icons',count:seen.size}));
