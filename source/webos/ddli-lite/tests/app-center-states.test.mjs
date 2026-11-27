import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const browser=new URL('../src/browser/',import.meta.url);
const storeSource=(await readFile(new URL('app-center-catalog-store.mjs',browser),'utf8')).replace(/^import .*;$/m,'const reactive=value=>value;');
const storeUrl='data:text/javascript;base64,'+Buffer.from(storeSource).toString('base64');
const {appCenterCatalogState:state}=await import(storeUrl);
const publicStoreSource=(await readFile(new URL('app-center-public-store.mjs',browser),'utf8'))
 .replace(/^import .*;$/m,'const reactive=value=>value;')
 .replace(/^import \{getPublicApi\}.*$/m,'const getPublicApi=path=>globalThis.__publicApi(path);');
const publicStoreUrl='data:text/javascript;base64,'+Buffer.from(publicStoreSource).toString('base64');
const {appCenterPublicState:publicState,loadAppCenterPublicCatalog}=await import(publicStoreUrl);
const source=await readFile(new URL('app-center-content.mjs',browser),'utf8');
const loaded=source.replace(/^import .*;$/gm,line=>{
 if(line.includes('vendor-vue-'))return 'const h=(tag,props,children)=>({tag,props,children});';
 if(line.includes('vendor-element-plus-'))return 'const ElCarousel="carousel",ElCarouselItem="slide";';
 if(line.includes('app-center-public-store'))return `import {appCenterPublicState,loadAppCenterPublicCatalog} from ${JSON.stringify(publicStoreUrl)};`;
 if(line.includes('app-center-catalog-store'))return `import {appCenterCatalogState,loadAppCenterCatalog} from ${JSON.stringify(storeUrl)};`;
 if(line.includes('app-center-contract'))return 'const collectAppCenterIds=()=>new Set(),collectAppCenterComponents=()=>new Set();';
 if(line.includes('app-center-host'))return 'const useNavConfig=()=>[],addAppCenterApp=()=>{},addAppCenterWidget=()=>{},openAppCenterWidget=()=>{};';
 if(line.includes('app-center-app-card'))return 'const AppCenterAppIcon="icon";';
 if(line.includes('app-center-listing'))return `import {buildAppCenterItems,buildPublicAppCenterItems,sortAppCenterItems,itemStats,isItemInstalled,itemCoverGradient,visibleCover} from ${JSON.stringify(new URL('../src/app-center-listing.mjs',import.meta.url).href)};`;
 if(line.includes('app-center-service'))return 'const loadAppCenterStats=()=>globalThis.__centerStats?globalThis.__centerStats():Promise.resolve({items:{},mine:{},authenticated:false}),rateAppCenterApp=()=>{},ensureWidgetPreviewStyles=()=>{};';
 if(line.includes('widget-icon-item'))return 'const WidgetIconItem="widget";';
 if(line.includes('app-center-theme'))return 'const appCenterThemeCss="";';
 if(line.includes('index-DVIb'))return 'const nativeDialogHost={};';
 if(line.includes('app-center-login'))return 'const appCenterLoginKey=()=>null,setAppCenterLoginKey=()=>{};';
 throw Error('Unmapped browser import: '+line);
});
const {default:component}=await import('data:text/javascript;base64,'+Buffer.from(loaded).toString('base64'));
function owner(){
 const vm={...component.data(),navConfig:[],...component.methods};
 for(const [name,get] of Object.entries(component.computed))Object.defineProperty(vm,name,{get:()=>get.call(vm)});
 return vm;
}
function flatten(node){
 if(node==null)return [];
 if(Array.isArray(node))return node.flatMap(flatten);
 if(typeof node!=='object')return [node];
 return [node,...flatten(node.children)];
}
function button(tree,label){return flatten(tree).find(node=>node?.tag==='button'&&node.children===label);}

test('public catalog failure exposes retry rather than empty-result actions and preserves filters',async()=>{
 const previousApi=globalThis.__publicApi,previousWindow=globalThis.window;
 let fail=true,calls=[];
 globalThis.window={};
 globalThis.__publicApi=async path=>{
  calls.push(path);
  if(fail)throw new Error('upstream ECONNRESET');
  return {items:[{appId:'fixture.reader',name:'Reader',kind:'app',summary:'Read',description:'## Reader\nReads',tags:['education'],devices:[],ratingCount:2,ratingAverage:4.5}],total:1,page:1,pageSize:24};
 };
 try{
  const vm=owner();vm.category='utility';vm.query='missing';
  await vm.refreshPublicCatalog();
  let tree=component.render.call(vm),nodes=flatten(tree);
  assert.ok(nodes.some(n=>n?.props?.role==='alert'));assert.ok(!nodes.some(n=>typeof n==='string'&&n.includes('ECONNRESET')));
  assert.ok(button(tree,'重试'));
  assert.ok(!button(tree,'清空搜索'));
  assert.equal(vm.category,'utility');
  fail=false;await button(tree,'重试').props.onClick();
  assert.equal(calls.length,2);assert.equal(vm.query,'missing');assert.equal(vm.category,'all');
  tree=component.render.call(vm);nodes=flatten(tree);
  assert.equal(nodes.find(n=>n?.tag==='input'&&n.props?.type==='search').props.value,'missing');
  assert.ok(!nodes.some(n=>n?.props?.role==='alert'));
  await flatten(tree).find(n=>n?.tag==='button'&&n.props?.['aria-label']==='清空搜索').props.onClick();
  tree=component.render.call(vm);
  assert.equal(vm.category,'all');
  assert.ok(!vm.availableCategories.some(([id])=>id==='catalog'));
  await vm.navigate(vm.availableCategories.find(([id])=>id!=='all'&&id!=='native')[0]);
  tree=component.render.call(vm);
  const details=flatten(tree).find(n=>n?.tag==='button'&&n.props?.['aria-label']==='查看 Reader');
  assert.ok(flatten(details).some(n=>n?.props?.class==='ac-poster-art'));
  details.props.onClick();assert.equal(vm.selected.name,'Reader');
  const detailNodes=flatten(vm.detail(vm.selected));
  assert.ok(detailNodes.includes('★ 4.5 / 5 · 2 人评分'));
  assert.ok(!detailNodes.some(n=>n?.props?.class==='ac-detail-actions'));
  assert.ok(!detailNodes.some(n=>n?.tag==='button'&&/^添加 /.test(n.props?.['aria-label']||'')));
 }finally{globalThis.__publicApi=previousApi;globalThis.window=previousWindow;}
});

test('public refresh failure hides cached cards and recovery clears an unavailable category',async()=>{
 const previousApi=globalThis.__publicApi,previousWindow=globalThis.window;
 let fail=false;
 globalThis.window={};
 globalThis.__publicApi=async()=>{
  if(fail)throw new Error('服务不可用');
  return {items:[{appId:'fixture.reader',name:'Reader',kind:'app',summary:'Read',description:'Reads',tags:['utility'],devices:[],ratingCount:0,ratingAverage:null}],total:1,page:1,pageSize:24};
 };
 try{
  const vm=owner();vm.category='utility';vm.query='Reader';
  await vm.refreshPublicCatalog();
  let tree=component.render.call(vm);
  assert.ok(flatten(tree).includes('Reader'));
  fail=true;await vm.refreshPublicCatalog();
  tree=component.render.call(vm);
  assert.ok(flatten(tree).some(n=>n?.props?.role==='alert'));
  assert.ok(!flatten(tree).some(n=>n?.tag==='article'));
  globalThis.__publicApi=async()=>({items:[],total:0,page:1,pageSize:24});
  await button(tree,'重试').props.onClick();
  assert.equal(vm.category,'all');
  tree=component.render.call(vm);
  assert.equal(flatten(tree).find(n=>n?.tag==='input'&&n.props?.type==='search').props.value,'Reader');
  assert.ok(!button(tree,'重试'));
 }finally{globalThis.__publicApi=previousApi;globalThis.window=previousWindow;}
});

test('public store asks for each page and never serves a completed response from cache',async()=>{
 const previousApi=globalThis.__publicApi;
 const calls=[];
 globalThis.__publicApi=async path=>{
  calls.push(path);
  const page=Number(new URL('https://example.test'+path).searchParams.get('page'));
  return {items:[{appId:'fixture.page'+page,name:'Page '+page,kind:'app',tags:[]}],total:2,page,pageSize:1};
 };
 try{
  publicState.items=[];publicState.total=0;
  await loadAppCenterPublicCatalog({page:1,pageSize:1});
  assert.match(calls[0],/^\/catalog\/apps\?page=1&pageSize=1$/);
  await loadAppCenterPublicCatalog({page:2,pageSize:1,append:true});
  assert.deepEqual(publicState.items.map(item=>item.appId),['fixture.page1','fixture.page2']);
  await loadAppCenterPublicCatalog({page:1,pageSize:1});
  assert.equal(calls.length,3);
  assert.deepEqual(publicState.items.map(item=>item.appId),['fixture.page1']);
 }finally{globalThis.__publicApi=previousApi;}
});

test('public catalogue never merges D1 widgets or routes their keys into install actions',async()=>{
 const previousApi=globalThis.__publicApi,previousWindow=globalThis.window;
 globalThis.window={};
 globalThis.__publicApi=async()=>({items:[{appId:'fixture.arcade',name:'Arcade',kind:'game',summary:'Play',description:'Play',tags:['game'],devices:[],ratingCount:1,ratingAverage:5}],total:1,page:1,pageSize:24});
 state.catalog=[];state.widgets=[{_id:'4'.repeat(24),component:'reader',name:'Reader',type:'component',tags:['education']}];state.loading=false;state.error='';
 try{
  const vm=owner();await vm.refreshPublicCatalog();
  await vm.navigate('all');
  const publicNodes=flatten(vm.listing());
  assert.ok(publicNodes.some(n=>n?.props?.['data-app-id']==='fixture.arcade'));
  assert.ok(!publicNodes.some(n=>n?.props?.['data-app-id']?.startsWith('widget-')));
  assert.ok(!publicNodes.some(n=>n?.tag==='button'&&/^添加 /.test(n.props?.['aria-label']||'')));
  vm.navigate('native');
  const nativeNodes=flatten(vm.listing());
  assert.ok(nativeNodes.some(n=>n?.props?.['aria-label']==='查看 Reader'));
  assert.ok(nativeNodes.some(n=>n?.tag==='button'&&n.props?.['aria-label']==='添加 Reader'));
 }finally{globalThis.__publicApi=previousApi;globalThis.window=previousWindow;}
});

test('mine uses installed apps and shows only the current account ratings',()=>{
 state.catalog=[];state.widgets=[{_id:'3'.repeat(24),component:'reader',name:'Reader',type:'component',tags:['education']}];state.loading=false;state.error='';
 const vm=owner();vm.category='mine';vm.isInstalled=()=>true;
 assert.equal(vm.filtered.length,1);
 vm.mineTab='reviews';vm.statsLoading=false;vm.stats={items:{},mine:{[vm.items[0].key]:4},authenticated:true};
 let tree=vm.listing();assert.ok(flatten(tree).includes('我的评分：4 星'));
 vm.statsLoading=true;tree=vm.listing();assert.ok(flatten(tree).includes('正在加载评价…'));assert.ok(!flatten(tree).includes('我的评分：4 星'));
 vm.statsLoading=false;vm.statsError='网络错误';tree=vm.listing();assert.ok(button(tree,'重试'));assert.ok(!flatten(tree).includes('尚未评价应用'));
 vm.statsError='';vm.stats={items:{},mine:{},authenticated:false};tree=vm.listing();assert.ok(button(tree,'登录'));
});

test('direct account entry reaches ratings and returns to installed apps',()=>{
 const vm=owner();component.watch.initialSection.call(vm,'mine');assert.equal(vm.category,'mine');assert.equal(vm.mineTab,'installed');
 vm.statsLoading=false;vm.stats.authenticated=true;
 button(vm.listing(),'评分与评价').props.onClick();assert.equal(vm.mineTab,'reviews');
 button(vm.listing(),'返回我的应用').props.onClick();assert.equal(vm.mineTab,'installed');
 vm.categoryButton(['all','发现','sparkles']).props.onClick();assert.equal(vm.category,'all');
});

test('guest rating and account actions request login without navigating away',()=>{
 const vm=owner(),app=vm.items[0],requested=[];
 vm.statsLoading=false;vm.login=key=>requested.push(key);
 const star=flatten(vm.rating(app)).find(node=>node?.props?.['aria-label']==='4 星');
 assert.equal(star.props.disabled,false);star.props.onClick();
 vm.accountEntry().props.onClick();assert.equal(vm.category,'all');
 vm.navigate('mine');button(vm.listing(),'评分与评价').props.onClick();assert.equal(vm.mineTab,'installed');
 assert.deepEqual(requested,[app.key,'account','mine']);
});

test('account recovers acquired apps only when absent from the desktop',()=>{
 state.widgets=[{_id:'1'.repeat(24),name:'阅读',component:'reader'},{_id:'2'.repeat(24),name:'日历',component:'calendar'}];
 const vm=owner();vm.navigate('mine');vm.statsLoading=false;vm.isInstalled=app=>app.row.component==='calendar';
 vm.stats={authenticated:true,items:{},mine:{},acquired:Object.fromEntries([...vm.items.map(app=>[app.key,app.name]),['widget-'+'3'.repeat(24),'旧应用']])};
 button(vm.listing(),'不在当前桌面').props.onClick();
 let tree=flatten(vm.listing());
 assert.ok(tree.some(node=>node?.props?.['aria-label']==='重新添加 阅读'));
 assert.ok(tree.includes('旧应用')&&tree.includes('已下架'));
 assert.ok(!tree.includes('日历'));
 vm.isInstalled=()=>true;tree=flatten(vm.listing());
 assert.ok(!tree.some(node=>node?.props?.['aria-label']==='重新添加 阅读'));
});

test('category starts with the top nine available apps without exposing add counts',()=>{
 state.widgets=Array.from({length:11},(_,i)=>({_id:i.toString(16).repeat(24),name:'工具'+i,component:'tool'+i,tags:['utility']}));
 const vm=owner();vm.navigate('native');vm.statsLoading=false;
 const keys=vm.items.map(app=>app.key);
 vm.stats.items=Object.fromEntries(keys.map((key,i)=>[key,{adds:i}]));
 vm.stats.items['widget-'+'f'.repeat(24)]={adds:99};
 vm.stats.items[keys.at(-1)].ratingCount=2;
 vm.stats.items[keys.at(-1)].ratingAverage=4.5;
 const rank=vm.listing().children[0],nodes=flatten(rank);
 assert.ok(nodes.includes('人气榜'));
 assert.deepEqual(nodes.filter(n=>n?.props?.['data-app-id']).map(n=>n.props['data-app-id']),keys.slice(-9).reverse());
 assert.ok(!nodes.some(n=>typeof n==='string'&&n.includes('次添加')));
 assert.ok(nodes.includes('★ 4.5 / 5')&&nodes.includes('暂无评分'));
 vm.stats.items={[keys[1]]:{adds:1},[keys[0]]:{adds:0}};
 assert.deepEqual(vm.ranking.map(app=>app.key),[keys[1]]);
});

test('a failed or superseded refresh never reveals the previous account ratings',async()=>{
 const vm=owner();vm.category='mine';vm.mineTab='reviews';vm.stats={items:{},mine:{old:5},authenticated:true};
 let finish;globalThis.__centerStats=()=>new Promise(resolve=>{finish=resolve;});
 try{
  const old=vm.refreshStats();assert.deepEqual(vm.stats.mine,{});assert.equal(vm.statsLoading,true);
  globalThis.__centerStats=async()=>{throw TypeError('Failed to fetch');};await vm.refreshStats();
  finish({items:{},mine:{old:5},authenticated:true});await old;
  assert.deepEqual(vm.stats.mine,{});assert.equal(vm.stats.authenticated,false);
  const failure=vm.rating({key:'old'});assert.ok(button(failure,'重试'));
  assert.ok(!flatten(failure).some(n=>typeof n==='string'&&/Failed to fetch|暂无评分/.test(n)));
  globalThis.__centerStats=async()=>({items:{},mine:{new:3},authenticated:true});await vm.refreshStats();
  assert.deepEqual(vm.stats.mine,{new:3});assert.equal(vm.statsError,'');
 }finally{delete globalThis.__centerStats;}
});
