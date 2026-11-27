import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const browser=new URL('../src/browser/',import.meta.url);
const storeSource=(await readFile(new URL('app-center-catalog-store.mjs',browser),'utf8')).replace(/^import .*;$/m,'const reactive=value=>value;');
const storeUrl='data:text/javascript;base64,'+Buffer.from(storeSource).toString('base64');
const {appCenterCatalogState:state,loadAppCenterCatalog}=await import(storeUrl);
const publicStoreSource=(await readFile(new URL('app-center-public-store.mjs',browser),'utf8')).replace(/^import .*;$/m,'const reactive=value=>value;').replace(/^import \{getPublicApi\}.*$/m,'const getPublicApi=path=>globalThis.__publicApi(path);');
const publicStoreUrl='data:text/javascript;base64,'+Buffer.from(publicStoreSource).toString('base64');
const {appCenterPublicState:publicState,loadAppCenterPublicCatalog}=await import(publicStoreUrl);
const source=await readFile(new URL('app-center-content.mjs',browser),'utf8');
const loaded=source.replace(/^import .*;$/gm,line=>{
 if(line.includes('vendor-vue-'))return 'const h=(tag,props,children)=>({tag,props,children});';
 if(line.includes('app-center-public-store'))return `import {appCenterPublicState,loadAppCenterPublicCatalog} from ${JSON.stringify(publicStoreUrl)};`;
 if(line.includes('app-center-catalog-store'))return `import {appCenterCatalogState,loadAppCenterCatalog} from ${JSON.stringify(storeUrl)};`;
 if(line.includes('app-center-contract'))return 'const collectAppCenterIds=()=>new Set(),collectAppCenterComponents=()=>new Set();';
 if(line.includes('app-center-host'))return 'const useNavConfig=()=>[],addAppCenterWidget=()=>{},openAppCenterWidget=()=>{};';
 if(line.includes('app-center-app-card'))return 'const AppCenterAppIcon="icon";';
 if(line.includes('app-center-listing'))return `import {buildAppCenterItems,buildPublicAppCenterItems,sortAppCenterItems,itemStats,isItemInstalled,itemCoverGradient,visibleCover} from ${JSON.stringify(new URL('../src/app-center-listing.mjs',import.meta.url).href)};`;
 if(line.includes('app-center-service'))return 'const loadLibrary=()=>globalThis.__centerLibrary?globalThis.__centerLibrary():Promise.resolve({user:null,items:[]}),getDetail=id=>globalThis.__centerDetail?globalThis.__centerDetail(id):Promise.resolve({appId:id}),acquireApp=()=>{},favoriteApp=()=>{},rateApp=()=>{},unrateApp=()=>{},getCenterSession=()=>globalThis.__centerSession?globalThis.__centerSession():Promise.resolve(null),ensureWidgetPreviewStyles=()=>{};';
 if(line.includes('widget-icon-item'))return 'const WidgetIconItem="widget";';
 if(line.includes('app-center-theme'))return 'const appCenterThemeCss="";';
 if(line.includes('index-DVIb'))return 'const nativeDialogHost={};';
 if(line.includes('app-center-login'))return 'const appCenterLoginKey=()=>null,setAppCenterLoginKey=()=>{};';
 throw Error('Unmapped browser import: '+line);
});
const {default:component}=await import('data:text/javascript;base64,'+Buffer.from(loaded).toString('base64'));
function owner(){const vm={...component.data(),navConfig:[],...component.methods};for(const [name,get] of Object.entries(component.computed))Object.defineProperty(vm,name,{get:()=>get.call(vm)});return vm;}
function flatten(node){if(node==null)return [];if(Array.isArray(node))return node.flatMap(flatten);if(typeof node!=='object')return [node];return [node,...flatten(node.children)];}
function button(tree,label){return flatten(tree).find(node=>node?.tag==='button'&&node.children===label);}

test('public catalog failure exposes retry rather than empty-result actions and preserves filters',async()=>{
 const previousApi=globalThis.__publicApi,previousWindow=globalThis.window;let fail=true,calls=[];globalThis.window={};
 globalThis.__publicApi=async path=>{calls.push(path);if(fail)throw new Error('upstream ECONNRESET');return {items:[{appId:'fixture.reader',name:'Reader',kind:'app',summary:'Read',description:'## Reader\nReads',tags:['education'],devices:[],ratingCount:2,ratingAverage:4.5}],total:1,page:1,pageSize:24};};
 try{const vm=owner();vm.category='utility';vm.query='missing';await vm.refreshPublicCatalog();let tree=component.render.call(vm),nodes=flatten(tree);assert.ok(nodes.some(n=>n?.props?.role==='alert'));assert.ok(!nodes.some(n=>typeof n==='string'&&n.includes('ECONNRESET')));assert.ok(button(tree,'重试'));assert.ok(!button(tree,'清空搜索'));assert.equal(vm.category,'utility');fail=false;await button(tree,'重试').props.onClick();assert.equal(calls.length,2);assert.equal(vm.query,'missing');tree=component.render.call(vm);assert.equal(flatten(tree).find(n=>n?.tag==='input'&&n.props?.type==='search').props.value,'missing');assert.ok(flatten(tree).includes('Reader'));}finally{globalThis.__publicApi=previousApi;globalThis.window=previousWindow;}
});

test('mine uses library appIds and separates installed, favorites, and reviews',()=>{
 const vm=owner();vm.category='mine';vm.statsLoading=false;vm.statsError='';vm.stats={user:{userId:'u1'},authenticated:true,library:[{appId:'app.reader',name:'Reader',kind:'app',iconUrl:'/reader.png',source:'platform',addedAt:'2026-01-01',favorited:true,myRating:4},{appId:'app.notes',name:'Notes',kind:'app',iconUrl:'/notes.png',source:'platform',addedAt:'2026-01-02',favorited:false,myRating:null}],mine:{'app.reader':4}};
 vm.mineTab='installed';assert.deepEqual(vm.filtered.map(x=>x.key),['app.reader','app.notes']);
 vm.mineTab='favorites';assert.deepEqual(vm.filtered.map(x=>x.key),['app.reader']);
 vm.mineTab='reviews';assert.deepEqual(vm.filtered.map(x=>x.key),['app.reader']);
 const tree=flatten(vm.listing());assert.ok(tree.some(n=>n?.props?.['data-app-id']==='app.reader'));assert.ok(!tree.some(n=>n?.props?.['data-app-id']==='app.notes'));
});

test('detail request failure is shown without substituting a successful-looking card',()=>{
 const prior=globalThis.window;globalThis.window={};
 try{const vm=owner();vm.selectedId='app.missing';vm.detailLoading=false;vm.detailError='详情暂不可用';vm.detailData=null;
 const tree=flatten(component.render.call(vm));assert.ok(tree.some(n=>n?.props?.role==='alert'));assert.ok(tree.some(n=>n?.tag==='button'&&n.children==='重试'));}finally{globalThis.window=prior;}
});

test('select requests full platform detail and ignores stale account detail responses',async()=>{
 const old=globalThis.__centerDetail;let requested=[];globalThis.__centerDetail=async id=>{requested.push(id);return {appId:id,name:id+' detail',description:'Full description',tags:[]};};
 try{const vm=owner();const select=vm.select({key:'app.reader',appId:'app.reader',source:'public',name:'Reader'});await select;assert.deepEqual(requested,['app.reader']);assert.equal(vm.detailData.name,'app.reader detail');}finally{globalThis.__centerDetail=old;}
});
test('library refresh clears prior account data before loading',async()=>{
 const old=globalThis.__centerLibrary;let resolve;globalThis.__centerLibrary=()=>new Promise(done=>{resolve=done;});
 try{const vm=owner();vm.stats={user:{userId:'old'},authenticated:true,library:[{appId:'app.secret',name:'Secret'}],mine:{'app.secret':5}};const pending=vm.refreshStats();assert.deepEqual(vm.stats.library,[]);assert.deepEqual(vm.stats.mine,{});resolve({user:{userId:'new'},items:[{appId:'app.reader',name:'Reader',favorited:false,myRating:null}]});await pending;assert.equal(vm.stats.user.userId,'new');assert.deepEqual(vm.stats.mine,{});}finally{globalThis.__centerLibrary=old;}
});

test('rating UI is absent for native catalog entries',()=>{
 const vm=owner(),app={key:'widget.reader',appId:'widget.reader',source:'native',kind:'native',name:'Reader',description:'',tags:[]};
 assert.equal(vm.rating(app),null);
});
test('native widget catalog loads only the bundled trusted manifest',async()=>{
 const originalFetch=globalThis.fetch,widgets=[{_id:'0123456789abcdef01234567',component:'todo',name:'Todo'}];
 let request;
 globalThis.fetch=async(path,options)=>{request={path,options};return {ok:true,json:async()=>({widgets})};};
 Object.assign(state,{catalog:[],widgets:[],loaded:false});
 try {
  const loaded=await loadAppCenterCatalog({refresh:true});
  assert.equal(request.path,'/ddli.cn/app-center-native-catalog.json');
  assert.equal(request.options.credentials,'same-origin');
  assert.deepEqual(loaded.widgets,widgets);
  assert.deepEqual(loaded.catalog,[]);
 } finally {globalThis.fetch=originalFetch;}
});
