import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';

test('desktop and preview consumers render adaptive icons and preserve dedicated layouts',()=>{
 const result=spawnSync(process.execPath,['--experimental-vm-modules','--input-type=module'],{encoding:'utf8',input:`
 import assert from 'node:assert/strict';
 import {readFile} from 'node:fs/promises';
 import {SourceTextModule,SyntheticModule} from 'node:vm';
 import {az as defineAsyncComponent} from ${JSON.stringify(new URL('../../../vendor/itab-2.3.31/chunks/vendor-vue-Nq1w0RH7.js',import.meta.url).href)};
 import {adaptNativeAppRegistry} from ${JSON.stringify(new URL('../src/itab-2331-native-apps.mjs',import.meta.url).href)};
 import {nativeIconDefaults,nativeIconReplacements,nativeIconUrl} from ${JSON.stringify(new URL('../src/app-icons.mjs',import.meta.url).href)};
 const browser=new URL(${JSON.stringify(new URL('../src/browser/',import.meta.url).href)});
 const h=(type,props,children)=>({type,props:props||{},children});
 const vue=new SyntheticModule(['W'],function(){this.setExport('W',h)});
 const icon=new SourceTextModule(await readFile(new URL('desktop-icon.mjs',browser),'utf8'));
 const iconMap=new SyntheticModule(['nativeIconDefaults','nativeIconReplacements'],function(){this.setExport('nativeIconDefaults',nativeIconDefaults);this.setExport('nativeIconReplacements',nativeIconReplacements)});
 await icon.link(specifier=>specifier.includes('vendor-vue')?vue:iconMap);await icon.evaluate();
 const component=icon.namespace.default;
 for(const size of ['mini','1x1','1x2','2x1','2x2','2x4']){
  const data={src:'/icons/old.svg',name:'Example'};
  const first=component.render.call({data,size});
  assert.equal(first.props.style.width,'100%');assert.equal(first.props.style.height,'100%');
  assert.equal(first.children.length,1);assert.equal(first.children[0].props.src,'/icons/old.svg');
  assert.equal(first.children[0].props.style.objectFit,'contain');
  assert.equal(first.children[0].props.style.width,'100%');assert.equal(first.children[0].props.style.height,'100%');
  data.src='/icons/new.svg';assert.equal(component.render.call({data,size}).children[0].props.src,'/icons/new.svg');
 }
 const gallery=new SourceTextModule(await readFile(new URL('gallery-card.mjs',browser),'utf8'));
 await gallery.link(specifier=>specifier.includes('vendor-vue')?vue:icon);await gallery.evaluate();
 const card=gallery.namespace.default.render.call({size:'2x4'});
 assert.equal(card.type,component);assert.equal(card.props.data.component,'gallery');
 const galleryImage=component.render.call(card.props);
 assert.equal(galleryImage.children[0].props.src,'/ddli.cn/app-icons/gallery.webp');
 assert.equal(nativeIconUrl('weather','https://files.itab.link/icons/weather.svg'),'/ddli.cn/app-icons/weather.webp');
 assert.equal(nativeIconUrl('weather','/__ddli/app-icons/weather.svg'),'/__ddli/app-icons/weather.svg');
 assert.equal(nativeIconUrl('weather','/__ddli/app-icons/weather.webp'),'/__ddli/app-icons/weather.webp');
 assert.equal(nativeIconUrl('weather','https://example.org/custom.svg'),'https://example.org/custom.svg');
 const source=await readFile(new URL(${JSON.stringify(new URL('../../../vendor/itab-2.3.31/chunks/main-Cgoff0cd.js',import.meta.url).href)}));
 const adapted=adaptNativeAppRegistry('/chunks/main-Cgoff0cd.js',source).toString();
 const prefix='../DialogApp/app/';
 const catalog=new SyntheticModule(['getAppCenterApp'],function(){this.setExport('getAppCenterApp',()=>({id:'sample',name:'Sample',icon_url:'/icons/sample.svg'}))});
 const store=new SyntheticModule(['appCenterCatalogState','loadAppCenterCatalog'],function(){this.setExport('appCenterCatalogState',{catalog:[]});this.setExport('loadAppCenterCatalog',async()=>{})});
 const center=new SourceTextModule(await readFile(new URL('app-center-app-card.mjs',browser),'utf8'));
 await center.link(specifier=>specifier.includes('vendor-vue')?vue:specifier.includes('contract')?catalog:store);await center.evaluate();
 const centerCard=center.namespace.default.render.call({app:{id:'sample',name:'Sample',icon_url:'/icons/sample.svg'},data:{appId:'sample'},failed:false});
 assert.equal(centerCard.props.src,'/icons/sample.svg');assert.equal(centerCard.props.style.objectFit,'contain');assert.equal(centerCard.props.style.width,'100%');assert.equal(centerCard.props.style.height,'100%');
 function factory(id){
  const key=JSON.stringify(prefix+id+'/icon/icon.vue')+':';
  const start=adapted.indexOf(key);assert.notEqual(start,-1);
  const end=adapted.indexOf(',"'+prefix,start+key.length);assert.notEqual(end,-1);
  return adapted.slice(start+key.length,end);
 }
 const fallback=new SourceTextModule('export default '+factory('sbti'),{importModuleDynamically:async()=>icon});
 await fallback.link(()=>{});await fallback.evaluate();
 const fallbackComponent=await defineAsyncComponent(fallback.namespace.default).__asyncLoader();
 const fallbackNode=fallbackComponent.render.call({size:'2x4',data:{}});
 assert.equal(fallbackNode.type,component);
 assert.equal(component.render.call(fallbackNode.props).children[0].props.src,'/ddli.cn/app-icons/sbti.webp');
 for(const id of ['weather','calendar','clock','notes','wallpaper']){
  const wrap=new SyntheticModule(['wrapDesktopIcon'],function(){this.setExport('wrapDesktopIcon',icon.namespace.wrapDesktopIcon)});
  const original=new SourceTextModule('import {wrapDesktopIcon as DDLI_WRAP_ICON} from \"wrap\";const __vite__mapDeps=()=>[],o=()=>Promise.resolve({default:{name:\"real\"}});export default '+factory(id));
  await original.link(()=>wrap);await original.evaluate();
  const wrapped=await defineAsyncComponent(original.namespace.default).__asyncLoader();
  const compact=wrapped.render.call({size:'1x1',data:{src:'https://files.itab.link/icons/'+id+'.svg'}});
  assert.equal(compact.type,component);
  assert.equal(component.render.call(compact.props).children[0].props.src,'/ddli.cn/app-icons/'+id+'.webp');
  assert.equal(wrapped.render.call({size:'2x2',data:{}}).type.name,'real');
 }
 `});
 assert.equal(result.status,0,result.stderr||result.stdout);
});
