import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';

const chunk=name=>JSON.stringify(new URL('../../../vendor/itab-2.3.31/chunks/'+name,import.meta.url).href);
const file=path=>JSON.stringify(new URL(path,import.meta.url).href);

test('desktop and preview consumers render adaptive icons and preserve dedicated layouts',()=>{
 const result=spawnSync(process.execPath,['--experimental-vm-modules','--input-type=module'],{encoding:'utf8',input:`
 import assert from 'node:assert/strict';
 import {readFile} from 'node:fs/promises';
 import {SourceTextModule,SyntheticModule} from 'node:vm';
 import {az as defineAsyncComponent} from ${chunk('vendor-vue-Nq1w0RH7.js')};
 import {adaptNativeAppRegistry} from ${file('../src/itab-2331-native-apps.mjs')};
 import {adaptItabDesktopLaunchers} from ${file('../src/itab-2331-components.mjs')};
 import {nativeIconDefaults,nativeIconReplacements,nativeIconUrl} from ${file('../src/app-icons.mjs')};
 import {getAppCenterApp} from ${file('../src/app-center-contract.mjs')};
 const browser=new URL(${JSON.stringify(new URL('../src/browser/',import.meta.url).href)});
 const chunkUrl=name=>new URL(${JSON.stringify(new URL('../../../vendor/itab-2.3.31/chunks/',import.meta.url).href)}+name);
 // desktop-icon.mjs installs its focus-visible rule while the module evaluates, so the harness owns that head.
 const head={children:[],appendChild(node){this.children.push(node);return node}};
 globalThis.document={head,createElement(tag){return {tagName:String(tag).toUpperCase(),textContent:'',style:{},children:[],setAttribute(name,value){this[name]=value},appendChild(node){this.children.push(node);return node}}}};
 const h=(type,props,children)=>({type,props:props||{},children});
 const vue=new SyntheticModule(['W'],function(){this.setExport('W',h)});
 // Options API instance: declared props proxied onto this, data() merged, computed exposed as getters.
 const setup=(definition,props={})=>{
  const self=typeof definition.data==='function'?definition.data():{};
  for(const [name,declaration] of Object.entries(definition.props||{})){
   const spec=typeof declaration==='function'?{type:declaration}:declaration;
   self[name]=props[name]!==undefined?props[name]:typeof spec.default==='function'?spec.default():spec.default;
  }
  for(const [name,getter] of Object.entries(definition.computed||{}))Object.defineProperty(self,name,{get:getter});
  return self;
 };
 const mount=(definition,props)=>definition.render.call(setup(definition,props));
 const icon=new SourceTextModule(await readFile(new URL('desktop-icon.mjs',browser),'utf8'));
 const iconMap=new SyntheticModule(['nativeIconDefaults','nativeIconReplacements'],function(){this.setExport('nativeIconDefaults',nativeIconDefaults);this.setExport('nativeIconReplacements',nativeIconReplacements)});
 await icon.link(specifier=>specifier.includes('vendor-vue')?vue:iconMap);await icon.evaluate();
 const component=icon.namespace.default;
 assert.equal(head.children.length,1);
 assert.match(head.children[0].textContent,/\\[role="button"\\]:focus-visible\\{outline:3px/);
 for(const size of ['mini','1x1','1x2','2x1','2x2','2x4']){
  const data={src:'/icons/old.svg',name:'Example'};
  const first=mount(component,{data,size});
  assert.equal(first.props.style.width,'100%');assert.equal(first.props.style.height,'100%');
  assert.equal(first.children.length,1);assert.equal(first.children[0].props.src,'/icons/old.svg');
  assert.equal(first.children[0].props.style.objectFit,'contain');
  assert.equal(first.children[0].props.style.width,'100%');assert.equal(first.children[0].props.style.height,'100%');
  data.src='/icons/new.svg';assert.equal(mount(component,{data,size}).children[0].props.src,'/icons/new.svg');
 }
 assert.equal(mount(component,{size:'1x1',data:{src:'https://files.itab.link/icons/weather.svg'}}).children[0].props.src,'/ddli.cn/app-icons/weather.webp');
 const themed=mount(component,{size:'1x1',data:{component:'gallery',backgroundColor:'#123456'}});
 assert.equal(themed.props.style.backgroundColor,'#123456');
 assert.equal(themed.children[0].props.src,'/ddli.cn/app-icons/gallery.webp');
 assert.equal(mount(component,{size:'1x1',data:{src:'https://example.org/custom.svg'}}).children[0].props.src,'https://example.org/custom.svg');
 assert.deepEqual(mount(component,{size:'1x1',data:{src:''}}).children,[]);
 const wrapDesktopIcon=icon.namespace.wrapDesktopIcon;
 const layout=wrapDesktopIcon({name:'LiveLayout'},'weather');
 for(const size of ['mini','1x1']){
  const compact=mount(layout,{size,data:{src:'https://files.itab.link/icons/weather.svg'}});
  assert.equal(compact.type,component);assert.equal(compact.props.data.component,'weather');
  assert.equal(mount(component,compact.props).children[0].props.src,'/ddli.cn/app-icons/weather.webp');
 }
 for(const size of ['1x2','2x1','2x2','2x4'])assert.equal(mount(layout,{size,data:{}}).type.name,'LiveLayout');
 assert.equal(mount(wrapDesktopIcon(null,'sbti'),{size:'2x4',data:{}}).type,component);
 const gallery=new SourceTextModule(await readFile(new URL('gallery-card.mjs',browser),'utf8'));
 await gallery.link(specifier=>specifier.includes('vendor-vue')?vue:icon);await gallery.evaluate();
 const card=mount(gallery.namespace.default,{size:'2x4'});
 assert.equal(card.type,component);assert.equal(card.props.data.component,'gallery');
 assert.equal(mount(component,card.props).children[0].props.src,'/ddli.cn/app-icons/gallery.webp');
 assert.equal(nativeIconUrl('weather','https://files.itab.link/icons/weather.svg'),'/ddli.cn/app-icons/weather.webp');
 assert.equal(nativeIconUrl('weather','/__ddli/app-icons/weather.svg'),'/__ddli/app-icons/weather.svg');
 assert.equal(nativeIconUrl('weather','/__ddli/app-icons/weather.webp'),'/__ddli/app-icons/weather.webp');
 assert.equal(nativeIconUrl('weather','https://example.org/custom.svg'),'https://example.org/custom.svg');
 const source=await readFile(chunkUrl('main-Cgoff0cd.js'));
 const adapted=adaptNativeAppRegistry('/chunks/main-Cgoff0cd.js',source).toString();
 const launcher=adaptItabDesktopLaunchers(Buffer.from(adapted)).toString();
 const preview=adaptNativeAppRegistry('/chunks/widget-icon-item-B0VcAN_r.js',await readFile(chunkUrl('widget-icon-item-B0VcAN_r.js'))).toString();
 assert.ok(preview.includes('d({key:0,size:a.size},i.$attrs,{data:{...a.row,...i.$attrs.data}})'));
 assert.ok(!preview.includes('d({key:0,size:a.size},i.$attrs)'));
 assert.ok(preview.includes(JSON.stringify('../../DialogApp/app/gallery/icon/icon.vue')));
 const prefix='../DialogApp/app/';
 const catalog=new SyntheticModule(['getAppCenterApp'],function(){this.setExport('getAppCenterApp',getAppCenterApp)});
 const appCenterCatalogState={catalog:[{id:'sample',name:'Sample',icon_url:'/icons/sample.svg'}]};
 const store=new SyntheticModule(['appCenterCatalogState','loadAppCenterCatalog'],function(){this.setExport('appCenterCatalogState',appCenterCatalogState);this.setExport('loadAppCenterCatalog',async()=>{})});
 const center=new SourceTextModule(await readFile(new URL('app-center-app-card.mjs',browser),'utf8'));
 await center.link(specifier=>specifier.includes('vendor-vue')?vue:specifier.includes('contract')?catalog:store);await center.evaluate();
 const centerCard=center.namespace.default;
 const centerInstance=setup(centerCard,{size:'2x4',data:{appId:'sample'}});
 const centerImage=centerCard.render.call(centerInstance);
 assert.equal(centerImage.props.src,'/icons/sample.svg');assert.equal(centerImage.props.style.objectFit,'contain');
 assert.equal(centerImage.props.style.width,'100%');assert.equal(centerImage.props.style.height,'100%');
 assert.equal(centerImage.props['data-app-id'],'sample');
 centerImage.props.onError();
 const centerFallback=centerCard.render.call(centerInstance);
 assert.equal(centerFallback.type,'div');assert.deepEqual(centerFallback.children,['S']);
 assert.match(centerFallback.props.style.background,/^linear-gradient\\(135deg, hsl\\(/);
 const zipInstance=setup(centerCard,{size:'1x1',data:{appId:'public-app',name:'Desktop Count',src:'/icons/count.svg'}});
 const zipIcon=centerCard.render.call(zipInstance);
 assert.equal(zipIcon.props.src,'/icons/count.svg');
 assert.equal(zipIcon.props.alt,'Desktop Count');
 zipIcon.props.onError();
 assert.deepEqual(centerCard.render.call(zipInstance).children,['D']);
 assert.deepEqual(mount(centerCard,{size:'2x4',data:{appId:'ghost'}}).children,['?']);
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
  const original=new SourceTextModule('import {wrapDesktopIcon as DDLI_WRAP_ICON} from \\"wrap\\";const __vite__mapDeps=()=>[],o=()=>Promise.resolve({default:{name:\\"real\\"}});export default '+factory(id));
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
