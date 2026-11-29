import {readdir,readFile,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {buildZip} from '../p8-package.mjs';
import {assertInspectable,inspectPackage} from '../../source/workers/src/packages/inspect.mjs';
const {transform}=createRequire(new URL('../../source/workers/package.json',import.meta.url))('esbuild');
export const previewGames=[['2048','2048'],['cut','切积木'],['tangguo','圣诞老人过悬崖'],['dino','恐龙快跑','1.0.1']];

export async function buildPreviewGames(destination){
 await mkdir(destination,{recursive:true});
 for(const [slug,name,version='1.0.0'] of previewGames){
  const dir=new URL(`../../source/vendor/preview-games/${slug}/`,import.meta.url);
  const manifest={schemaVersion:1,appId:`game.${slug}`,kind:'game',name,version,entry:'index.html',devices:{desktop:'window'}};
  const files=[{name:'aitab.manifest.json',data:JSON.stringify(manifest)}];
  for(const rel of (await readdir(dir,{recursive:true})).sort()){
   const file=rel.split(path.sep).join('/');if(!path.extname(file))continue;
   let data=await readFile(new URL(file,dir),'utf8');
   if(slug==='2048'){
    // The runtime frame uses system fonts and has no browser chrome or iOS splash screen.
    if(file==='index.html')data=data.replace(/<!--[\s\S]*?-->/g,'').replace(/<link (?:rel="(?:shortcut icon|apple-touch[^\"]*)")[^>]*>/g,'');
    if(file==='style/main.css')data=data.replace('@import url(fonts/clear-sans.css);','');
    if(file==='js/local_storage_manager.js')data=data.replace('var storage = window.localStorage;','').replace('try {','try {\n    var storage = window.localStorage;');
   }
   if(slug==='cut'&&file==='index.js'){
    // Opaque package frames cannot access localStorage. Keep the high score for this game session.
    const start=data.indexOf('const highScoreKey ='),end=data.indexOf('// utils.js',start);
    if(start<0||end<start)throw Error('CUT_SCORE_SECTION_CHANGED');
    data=data.slice(0,start)+'let highScore = 0;\nconst getHighScore = () => highScore;\nconst setHighScore = score => { highScore = score; };\n'+data.slice(end);
   }
   if(file.endsWith('.js')||file.endsWith('.css'))data=(await transform(data,{loader:file.endsWith('.js')?'js':'css',minifyWhitespace:true,legalComments:'inline'})).code;
   files.push({name:file,data});
  }
  const buffer=buildZip(files);assertInspectable(inspectPackage(buffer,{expected:manifest}));
  await writeFile(path.join(destination,manifest.appId+'.zip'),buffer);
 }
}
