import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import {validDesktop} from '../../ddli-api/src/lib/contracts.mjs';
import {retireMiniGamesDesktop} from './app-center-games-cutover.mjs';
import {removeRetiredDesktop} from './retired-components.mjs';
import {ensureDesktopEntries} from './desktop-entries.mjs';
// Only the bundled defaults are passed here; stored user URLs are never rewritten.
export function stripItabDefaultPromotion(url){
 if(typeof url!=='string'||!/^https?:\/\//i.test(url))return url;
 const marketing=/^(?:utm(?:_.*)?|ref|from|source|channel|referrer_s|s|seller|promotionchannel|open_from|fr|m_source|invitecode)$/i;
 const decode=value=>{try{return decodeURIComponent(value.replace(/\+/g,' '));}catch{return value;}};
 return url.split('#').map(part=>{
  const at=part.indexOf('?');if(at<0)return part;
  const prefix=part.slice(0,at),query=part.slice(at+1),fields=query.split('&');
  const kept=fields.filter(field=>{const equal=field.indexOf('=');if(equal<0)return true;return !(marketing.test(decode(field.slice(0,equal)))&&/itab/i.test(decode(field.slice(equal+1))));});
  return kept.length===fields.length?part:prefix+(kept.length?'?'+kept.join('&'):'');
 }).join('#');
}
export async function loadItab2331Defaults(directory){
 async function pinned(file,digest){const bytes=await readFile(path.join(directory,'chunks',file));if(createHash('sha256').update(bytes).digest('hex')!==digest)throw Error('ITAB_DEFAULTS_CHANGED');return bytes.toString();}
 const nav=await pinned('defaultNavConfig-B7uRQ5vb.js','8d87c2e9175c92cc3cebb6832b018a295b897628f18113fdfb2b80fe5f5681e1');
 const store=await pinned('stocksCache-Bg9B71aN.js','29300247b480dc12ee20d7c3232dc84dc5c4f3260b3c299c81af2e099ca27c56');
 const begin=store.indexOf(',p={lang:'),end=store.indexOf(',m=Object.freeze',begin);
 if(!nav.startsWith('const i=')||!nav.trim().endsWith(';export{i as default};')||begin<0||end<begin)throw Error('ITAB_DEFAULTS_SEAM_CHANGED');
 const evaluate=text=>JSON.parse(JSON.stringify(vm.runInNewContext('('+text+')',Object.create(null),{timeout:100,contextCodeGeneration:{strings:false,wasm:false}})));
 const rawNav=evaluate(nav.slice(8,nav.indexOf(';export{i as default};')));
 const adaptItems=items=>{for(const item of items||[]){
  if(item.id==='-GlRzTMT11'&&item.name==='iTab新标签页'&&item.url==='https://itab.link'){item.name='AiTab';item.url='aitab://ddli-home';item.src='/favicon.ico';}
  if(item.name==='iTab新手引导')item.name='AiTab 新手引导';
  if(typeof item.url==='string')item.url=stripItabDefaultPromotion(item.url.replace(/^itab:\/\//,'aitab://'));
  if(Array.isArray(item.children))adaptItems(item.children);
 }};
 for(const group of rawNav||[])adaptItems(group.children);
 const result=removeRetiredDesktop(retireMiniGamesDesktop({schemaVersion:1,navConfig:ensureDesktopEntries(rawNav),baseConfig:evaluate(store.slice(begin+3,end)),unionConfig:[],createdBy:'iTab 2.3.31 bundled defaults'}));
 // Bundled wallpaper: the mirrored rose photo, not the upstream promotional default.
 const defaultWallpaper={mask:0,blur:0,type:1,name:'',time:0,autoCategory:[],source:'',switchBtn:false,
  src:'https://files.itab.link/wallpaper/wallspic/166228.jpg?x-oss-process=image/resize,limit_1,w_2560,h_1440/quality,Q_94/format,webp',
  thumb:'https://files.itab.link/wallpaper/wallspic/166228.jpg?x-oss-process=image/resize,limit_1,w_307,h_172/quality,Q_93/format,webp'};
 result.baseConfig={...result.baseConfig,wallpaper:{...result.baseConfig.wallpaper,...defaultWallpaper}};
 if(!validDesktop(result))throw Error('ITAB_DEFAULTS_INVALID');return result;
}
