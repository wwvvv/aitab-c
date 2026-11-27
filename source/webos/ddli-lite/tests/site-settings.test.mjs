import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {DEFAULT_SITE_BASICS,parseSiteBasics,createSiteSettingsHandler} from '../src/site-settings.mjs';
import {prepareSiteSettings} from '../src/browser/startup.mjs';
import {adaptItabSiteModule,siteModulePaths} from '../src/itab-2331-site.mjs';

const origin='http://127.0.0.1:18149';
const basics={name:'DDLI 测试站',icon:origin+'/icon/icon_192.png',description:'自己的新标签页',helpUrl:'https://example.com/help?q=1',contactUrl:'https://example.com/contact'};

test('site basics are exactly five plain fields, preserve text and accept only HTTP links',()=>{
 assert.deepEqual(parseSiteBasics({...basics,name:'  DDLI 测试站  '}),basics);
 assert.deepEqual(parseSiteBasics(DEFAULT_SITE_BASICS),DEFAULT_SITE_BASICS);
 for(const patch of [{name:''},{name:'x'.repeat(81)},{description:'x'.repeat(501)},{name:'bad\nname'},
  {icon:'javascript:alert(1)'},{helpUrl:'data:text/html,wrong'},{contactUrl:'https://user:secret@example.com/'},
  {contactUrl:'//example.com/'},{helpUrl:null},{registrationOpen:true}])assert.throws(()=>parseSiteBasics({...basics,...patch}),e=>e.status===400);
 assert.throws(()=>parseSiteBasics({name:'only name'}),e=>e.status===400);
});

test('public settings expose no registration/template/account data; links redirect without identity',async()=>{
 const queries=[];
 const handle=createSiteSettingsHandler({origin,pool:{async query(sql){queries.push(sql);return {rows:[{site_basics:basics,registration_open:true,default_desktop:{private:'fixture'}}]};}}});
 const r=await handle(new Request(origin+'/dtab/site-settings'));
 assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');
 assert.deepEqual(await r.json(),{code:200,data:basics});
 for(const [p,key]of [['help','helpUrl'],['contact','contactUrl']]){
  const r=await handle(new Request(origin+'/dtab/site/'+p+'?userId=must-not-forward'));
  assert.equal(r.status,302);assert.equal(r.headers.get('location'),basics[key]);
 }
 assert.ok(queries.every(sql=>/^SELECT site_basics FROM aitab_lite.site_settings WHERE singleton$/.test(sql)));
 assert.equal((await handle(new Request(origin+'/dtab/site-settings',{method:'POST'}))).status,405);
 assert.equal((await handle(new Request('https://other.invalid/dtab/site-settings'))).status,403);
 assert.equal((await handle(new Request(origin+'/dtab/site-settings',{method:'HEAD'}))).body,null);
});

test('unset help/contact explain locally; database error does not expose internals',async()=>{
 let fail=false;
 const handle=createSiteSettingsHandler({origin,pool:{async query(){if(fail)throw Error('private fixture db credential');return {rows:[{site_basics:DEFAULT_SITE_BASICS}]};}}});
 for(const p of ['help','contact']){
  const r=await handle(new Request(origin+'/dtab/site/'+p));assert.equal(r.status,200);
  assert.equal(r.headers.get('location'),null);assert.match(await r.text(),/尚未设置/);
 }
 fail=true;const r=await handle(new Request(origin+'/dtab/site-settings'));assert.equal(r.status,503);
 assert.ok(!(await r.text()).includes('credential'));
});

function documentFixture(){
 const nodes=new Map(['meta[name="description"]','link[rel="icon"]','link[rel="apple-touch-icon"]'].map(s=>[s,{attributes:{},setAttribute(k,v){this.attributes[k]=v;}}]));
 return {nodes,document:{title:'新标签页',querySelector:s=>nodes.get(s)}};
}
test('browser applies metadata only, leaves native body and personal storage alone; failure keeps usable defaults',async()=>{
 const {document,nodes}=documentFixture(),scope={};
 const value=await prepareSiteSettings({document,scope,fetchImpl:async(path,opts)=>{
  assert.equal(path,'/dtab/site-settings');assert.equal(opts.credentials,'omit');return Response.json({code:200,data:basics});
 }});
 assert.deepEqual(value,basics);assert.equal(document.title,basics.name);
 assert.equal(nodes.get('meta[name="description"]').attributes.content,basics.description);
 assert.equal(nodes.get('link[rel="icon"]').attributes.href,basics.icon);
 assert.equal(nodes.get('link[rel="apple-touch-icon"]').attributes.href,basics.icon);
 assert.equal(scope.__DDLI_SITE_BASICS__.name,basics.name);
 await prepareSiteSettings({document,scope,fetchImpl:async()=>{throw Error('offline fixture');}});
 assert.equal(document.title,'AiTab 新标签页');
});


test('native settings keep markup, reuse help/contact slots, stop forwarding feedback auth and restore configured title',async()=>{
 const root=new URL('../../../vendor/itab-2.3.31/',import.meta.url);
 for(const path of siteModulePaths){
  const bytes=await readFile(new URL('.'+path,root));
  const adapted=adaptItabSiteModule(path,bytes).toString();
  assert.throws(()=>adaptItabSiteModule(path,Buffer.from('changed')),/ITAB_SITE_MODULE_CHANGED/);
  assert.throws(()=>adaptItabSiteModule(path,Buffer.concat([bytes,Buffer.from('\n')])),/ITAB_SITE_MODULE_CHANGED/);
  if(path.includes('/app-BFeJIycl')){
   assert.ok(adapted.includes('__DDLI_SITE_BASICS__?.name'));
   assert.ok(!adapted.includes('itab.link/logo/logo.svg'));
  }else if(path.includes('/defaultNavConfig-')){
   assert.ok(!adapted.includes('url:"https://itab.link",type:"icon",name:"iTab新标签页"'));
   for(const target of ['https://topd.tencent.com/ai','https://www.67tool.com/','https://rebang.today/','http://www.smzdm.com/','https://time.geekbang.org/'])assert.ok(adapted.includes('url:"'+target+'"'),target);
   assert.ok(adapted.includes('url:"https://pptgo.cn/?utm_source=referrals&_channel_track_key=tpxzQ4ud"'));
   assert.ok(adapted.includes('url:"https://pptgo.cn?utm_source=referrals&_channel_track_key=d98KCRn9"'));
  }else if(path.includes('/IconError-')){
   assert.ok(adapted.includes('当前组件不可用或未内置'));
   assert.ok(!adapted.includes('https://itab.link'));
  }else if(path.includes('/staleAssetReload-')){
   const fallback = text => {
    const found = /const Ip=(\{[^;]+\});function Ep/.exec(text);
    assert.ok(found, 'pinned native weather fallback must exist');
    return new Function('return ('+found[1]+')')();
   };
   assert.equal(fallback(bytes.toString()).now.tmp,0);
   const pending=fallback(adapted);
   assert.equal(pending.location.name,'加载中');
   assert.equal(pending.now.tmp,'--');
   assert.deepEqual(pending.daily_forecast[0],{tmp_max:'--',tmp_min:'--'});
   assert.deepEqual(pending.air_now_city,{qlty:'--',aqi:'--'});
   assert.ok(adapted.includes('now:e.now||{tmp:"--"}'));
   const movieStyle=source=>{
    const expressions=[...source.matchAll(/style:Y\((`background-image:[^`]*`)\)/g)]
     .map(match=>match[1]).filter(value=>value.includes('n.value.mov_pic'));
    assert.equal(expressions.length,1,'the actual pinned movie style must have one extraction seam');
    return new Function('n','return '+expressions[0]+';');
   };
   const originalStyle=movieStyle(bytes.toString()),style=movieStyle(adapted);
   assert.equal(originalStyle({value:{}}),'background-image:url(undefined);color:#fff');
   for(const value of [{},{mov_pic:undefined},{mov_pic:null},{mov_pic:''},{mov_pic:' \t\r\n '}])
    assert.equal(style({value}),'background-image:none;color:#fff');
   assert.equal(style({value:{mov_pic:' ',color:'a1b2c3'}}),'background-image:none;color:#a1b2c3');
   const picture='https://images.example.test/poster%20one.jpg?w=320&format=webp';
   const loaded={mov_pic:picture,color:'a1b2c3'};
   assert.equal(style({value:loaded}),'background-image:url('+picture+');color:#a1b2c3');
   assert.equal(style({value:loaded}),originalStyle({value:loaded}));
   assert.equal(style({value:{mov_pic:picture}}),'background-image:url('+picture+');color:#fff');
   assert.equal(style({value:{mov_pic:picture}}),originalStyle({value:{mov_pic:picture}}));
  }
 }
});
