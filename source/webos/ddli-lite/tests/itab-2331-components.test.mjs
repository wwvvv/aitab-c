import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import vm from 'node:vm';
import {adaptItabComponentTransport,adaptItabComponentBar,adaptItabComponentContent,adaptItabComponentSettings,adaptItabDesktopLaunchers,adaptItabSportContent,adaptItabWeatherStore} from '../src/itab-2331-components.mjs';
const file=new URL('../../../../source/vendor/itab-2.3.31/chunks/subscription-DxsGWDR8.js',import.meta.url);
test('actual 2.3.31 component module preserves exports and routes all requests through DDLI',async()=>{
  const original=await readFile(file),adapted=adaptItabComponentTransport(original).toString();
  assert.throws(()=>adaptItabComponentTransport(Buffer.concat([original,Buffer.from(' ')])),/TRANSPORT_CHANGED/);
  const parsed=spawnSync(process.execPath,['--check','--input-type=module'],{input:adapted,encoding:'utf8'});
  assert.equal(parsed.status,0,parsed.stderr);
  assert.ok(adapted.includes('export{f as a,unavailable as b,b as c,unavailable as d,h as e,l as f,g,m,unavailable as p}'));
  for(const secret of ['signaturekey','authorization','getClientId','stocksCache'])assert.ok(!adapted.includes(secret));
  const calls=[],context={FormData,nativeBridge:{component:(route,options)=>{calls.push({route,options});return {code:200,data:[]};}}};
  vm.runInNewContext(adapted.replace(/^import[^\n]*\n/,'').replace(/export\{[^}]+\};/,'')+'globalThis.transport=m;globalThis.pay=unavailable;',context);
  const fileBlob=new Blob(['test']);
  await context.transport.post('/api/pdfbox/pdfConversion',{file:fileBlob,type:'word',password:undefined},{headers:{'Content-Type':'multipart/form-data'}});
  assert.ok(calls[0].options.body instanceof FormData);
  assert.equal(await calls[0].options.body.get('file').text(),'test');
  assert.equal(calls[0].options.body.has('password'),false);
  const merge=[{fileUrl:'upload:fixture'}];await context.transport.post('/api/pdfbox/mergeMorePdf',merge);
  assert.equal(calls.at(-1).options.body,merge);
  await context.transport.delete('/api/doc-conversion-records/delete',{data:{id:'fixture'}});
  assert.equal(calls.at(-1).options.method,'DELETE');assert.equal(calls.at(-1).options.body.id,'fixture');
  await context.transport.get('/api/payment-order/getCurrentUserOrder',{params:{orderNo:'ignored'}});
  assert.equal(Object.keys(calls.at(-1).options.params).length,0);
  const before=calls.length;
  for(const route of ['https://api.itab.link/api/member/getMemberInfo','/api/membership-subscription/wxPay','toString'])await assert.rejects(context.transport.get(route),/未开放/);
  await assert.rejects(context.pay(),/不提供购买或支付/);assert.equal(calls.length,before);
  assert.deepEqual(await readFile(file),original);
});
test('current native free-tool bar and PDF module compile with pinned originals',async()=>{
  for(const [name,adapt] of [['bar-79tjJJ6X.js',adaptItabComponentBar],['Content-B_zHcnaO.js',adaptItabComponentContent]]){
    const original=await readFile(new URL(name,file));const source=adapt(original).toString();
    assert.throws(()=>adapt(Buffer.concat([original,Buffer.from(' ')])),/CHANGED/);
    const parsed=spawnSync(process.execPath,['--check','--input-type=module'],{input:source,encoding:'utf8'});
    assert.equal(parsed.status,0,parsed.stderr);
    if(name.startsWith('bar')){assert.ok(!source.includes('X.value=!0'));assert.ok(source.includes('operations?.length>0'));assert.ok(!source.includes('立即购买'));}
    else {assert.ok(!source.includes('请开通会员'));assert.ok(source.includes('i.value._id?false?'));assert.ok(!source.includes('仅保留近30天数据'));assert.ok(!source.includes('(null==(l=e.postConversionAddress)?void 0:l.split(".").pop())'));assert.ok(source.includes('e.content?.split(".").pop()||'));}
    assert.deepEqual(await readFile(new URL(name,file)),original);
    if(name.startsWith('Content')){
      assert.equal(source.split('l>15').length-1,5);
      assert.equal(source.split('15MiB').length-1,11);
      assert.ok(!source.includes('50MB'));
      assert.ok(!source.includes('布局优先'));
      assert.ok(source.includes('文字提取（不还原版式）'));
      assert.ok(source.includes('每页生成幻灯片图片，不是可编辑文字'));
    }
  }
});
test('real 2.3.31 polling ends loading on rejection/failure/completion and polls only pending tasks',async()=>{
  const source=adaptItabComponentContent(await readFile(new URL('Content-B_zHcnaO.js',file))).toString();
  const at=source.indexOf('const e=await Promise.resolve().then(()=>hl(t.id))');
  const start=source.lastIndexOf('async function c(){',at),end=source.indexOf('return H(()=>t.id',at);
  assert.ok(start>=0&&end>start);
  for(const mode of ['rejected','failed','completed','pending']){
    const state={},events=[],i={value:0},s={value:''};let scheduled=0;
    const context={t:{id:'test',state},p:null,i,s,n:(...args)=>events.push(args),clearTimeout(){},setTimeout(){scheduled++;return 1;},
      hl:()=>{if(mode==='rejected')throw Error('offline');return Promise.resolve(mode==='failed'?{code:422}:{code:200,data:mode==='pending'?0:{postConversionAddress:'result:opaque-id',sourceFileName:'sample.pdf',content:'sample.docx'}});}};
    vm.runInNewContext(source.slice(start,end)+'globalThis.poll=c;',context);await context.poll();
    if(mode==='pending'){assert.equal(state.loading,true);assert.equal(scheduled,1);assert.equal(events.length,0);}
    else{assert.equal(state.loading,false);assert.equal(scheduled,0);assert.equal(events[0][0],'end');assert.equal(state.error,mode!=='completed');if(mode==='completed')assert.equal(state.fileName,'sample.docx');}
  }
});
test('native settings lists only reported capabilities, clears stale rows and handles errors honestly',async()=>{
  const original=await readFile(new URL('subscription-BlhkbPyB.js',file));
  const source=adaptItabComponentSettings(original).toString();
  assert.throws(()=>adaptItabComponentSettings(Buffer.concat([original,Buffer.from(' ')])),/SETTINGS_CHANGED/);
  const parsed=spawnSync(process.execPath,['--check','--input-type=module'],{input:source,encoding:'utf8'});assert.equal(parsed.status,0,parsed.stderr);
  const start=source.indexOf('async function S(){'),end=source.indexOf('p(w,S)',start);assert.ok(start>0&&end>start);
  for(const mode of ['available','empty','error','guest']){
    let calls=0;const context={P:{value:[{memberTypeName:'stale'}]},w:{value:mode!=='guest'},aitabBridge:{component:async route=>{calls++;assert.equal(route,'/status');if(mode==='error')throw Error('offline');return {data:{operations:mode==='available'?['pdf-to-word','unknown-operation']:[]}};}}};
    vm.runInNewContext(source.slice(start,end)+'globalThis.load=S;',context);await context.load();
    if(mode==='guest'){assert.equal(calls,0);assert.equal(context.P.value.length,0);}
    else {assert.equal(context.P.value.length,1);assert.equal(context.P.value[0].availableTimes,mode==='available'?'免费可用':mode==='empty'?'暂无已就绪能力':'状态读取失败，请稍后重试');}
  }
  assert.ok(source.includes('第一版免费，无需购买'));assert.ok(!source.includes('_(e.maxTimes)'));
  assert.deepEqual(await readFile(new URL('subscription-BlhkbPyB.js',file)),original);
});
test('original sport match distinguishes empty, failure and recovery without inventing rows',async()=>{
  const original=await readFile(new URL('Content-CiUZm1pp.js',file));
  const source=adaptItabSportContent(original).toString();
  assert.throws(()=>adaptItabSportContent(Buffer.concat([original,Buffer.from(' ')])),/SPORT_CONTENT_CHANGED/);
  const start=source.indexOf('function D(a){null==Y||Y.abort()'),end=source.indexOf('return D(x.params)',start);
  assert.ok(start>=0&&end>start);
  let response=null;
  const context={AbortController,Y:null,v:{value:false},b:{value:[]},DDLI_sportError:{value:false},
    B:()=>response instanceof Error?Promise.reject(response):Promise.resolve({data:response}),A:{isCancel:()=>false}};
  vm.runInNewContext(source.slice(start,end)+'globalThis.load=D',context);
  const load=async value=>{response=value;context.load({});await new Promise(resolve=>setImmediate(resolve))};
  await load(null);assert.equal(context.b.value.length,0);assert.equal(context.DDLI_sportError.value,false);
  await load(new Error('offline'));assert.equal(context.b.value.length,0);assert.equal(context.DDLI_sportError.value,true);
  await load([{startTime:0}]);assert.equal(context.b.value.length,1);assert.equal(context.DDLI_sportError.value,false);
  await load({});assert.equal(context.DDLI_sportError.value,true);
  const parsed=spawnSync(process.execPath,['--check','--input-type=module'],{input:source,encoding:'utf8'});assert.equal(parsed.status,0,parsed.stderr);
});
test('weather store exposes failed loads and permits another initialization',async()=>{
  const original=await readFile(new URL('store-CFIh-5RX.js',file)),source=adaptItabWeatherStore(original).toString();
  assert.throws(()=>adaptItabWeatherStore(Buffer.concat([original,Buffer.from(' ')])),/WEATHER_STORE_CHANGED/);
  const start=source.indexOf('async function T(){'),end=source.indexOf('return T(),',start);
  assert.ok(start>0&&end>start);
  let fails=true,weatherLoads=0,hourlyLoads=0;
  const context={A:null,a:{value:{location:{id:'test-city'}}},j:{value:false},E(){},
    D:async()=>({getItem:async()=>null}),
    L:async()=>{weatherLoads++;if(fails)throw Error('weather unavailable');},
    C:async()=>{hourlyLoads++;}};
  vm.runInNewContext(source.slice(start,end)+'globalThis.init=T;',context);
  await context.init();
  assert.equal(context.j.value,true);
  assert.equal(weatherLoads,1);assert.equal(hourlyLoads,0);
  fails=false;await context.init();
  assert.equal(weatherLoads,2);assert.equal(hourlyLoads,1);
  await context.init();assert.equal(weatherLoads,2);
  const parsed=spawnSync(process.execPath,['--check','--input-type=module'],{input:source,encoding:'utf8'});assert.equal(parsed.status,0,parsed.stderr);
});

test('desktop launcher keyboard activation uses the original click without intercepting child controls',async()=>{
  const source=adaptItabDesktopLaunchers(await readFile(new URL('main-Cgoff0cd.js',file))).toString();
  const end=source.indexOf('const __vite__mapDeps=');assert.ok(end>0);
  const helper=source.slice(0,end).replace(/^import[^\n]*\n/,'');
  for(const tail of [false,true]){
    const item=tail?'t.app':'t';
    const start=source.indexOf(`...DDLI_desktopLauncher(${item},`);
    const finish=source.indexOf('},[(V(),ee(ce,null,[C(xt,',start);
    assert.ok(start>0&&finish>start);
    const props=source.slice(start,finish);
    let clicks=0;
    const context={t:tail?{app:{type:'icon',name:'添加图标',url:'aitab://add'}}:{type:'component',component:'weather',size:'1x1',name:'天气'},
      f:{value:'still'},X:fn=>fn,Ie(){},we(){},Ae(){clicks++;}};
    vm.runInNewContext(helper+`globalThis.props=({${props}});`,context);
    assert.equal(context.props.role,'button');assert.equal(context.props.tabindex,0);
    assert.equal(context.props['aria-label'],tail?'添加图标':'天气');
    let prevented=0;
    const target={querySelector:()=>null,click(){context.props.onClick({});}};
    for(const key of ['Enter',' ']){
      context.props.onKeydown({key,target,currentTarget:target,repeat:false,preventDefault(){prevented++;}});
      assert.equal(clicks,1);assert.equal(prevented,1);
      clicks=0;prevented=0;
    }
    context.props.onKeydown({key:'Enter',target,currentTarget:target,repeat:true,preventDefault(){prevented++;}});
    context.props.onKeydown({key:' ',target:{},currentTarget:target,repeat:false,preventDefault(){prevented++;}});
    assert.equal(clicks,0);assert.equal(prevented,0);
  }
  const context={};
  vm.runInNewContext(helper+'globalThis.props=DDLI_desktopLauncher({type:"component",component:"weather",size:"2x2"},true);',context);
  assert.equal(context.props.role,undefined);assert.equal(context.props.onKeydown,undefined);
});

test('feedback desktop icons use the feedback form for mouse and keyboard activation',async()=>{
  const source=adaptItabDesktopLaunchers(await readFile(new URL('main-Cgoff0cd.js',file))).toString();
  const end=source.indexOf('const __vite__mapDeps=');
  const helper=source.slice(0,end).replace(/^import[^\n]*\n/,'').replace('import("/ddli.cn/product-feedback.mjs")','Promise.resolve({openFeedback})');
  for(const tail of [false,true]){
    const item=tail?'t.app':'t',start=source.indexOf(`...DDLI_desktopLauncher(${item},`);
    const finish=source.indexOf('},[(V(),ee(ce,null,[C(xt,',start);
    const feedback={id:'ddli-desktop-feedback',type:'icon',name:'产品反馈',url:'aitab://feedback'};
    let opened=0,native=0;
    const context={t:tail?{app:feedback}:feedback,f:{value:'still'},X:fn=>fn,Ie(){},we(){},Ae(){native++;},openFeedback(){opened++;}};
    vm.runInNewContext(helper+`globalThis.props=({${source.slice(start,finish)}});`,context);
    assert.equal(context.props['aria-label'],'产品反馈');
    const target={click(){context.props.onClick({});}};
    context.props.onClick({});
    for(const key of ['Enter',' '])context.props.onKeydown({key,target,currentTarget:target,repeat:false,preventDefault(){}});
    await Promise.resolve();
    assert.equal(opened,3);assert.equal(native,0);
  }
});
