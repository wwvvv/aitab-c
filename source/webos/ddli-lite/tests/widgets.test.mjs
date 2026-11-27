import test from 'node:test';
import assert from 'node:assert/strict';
import {parseWidget,parseWidgetQuery} from '../src/widget-contract.mjs';
import {createWidgets,widgetDescription} from '../src/widgets.mjs';
import {createPublic} from '../src/public.mjs';
import {retiredComponents} from '../src/retired-components.mjs';
import {externalIframeComponents} from '../src/external-iframe-components.mjs';
const value={name:'时钟',description:'说明',icon:'',categories:['tool','ideas'],sortOrder:1,published:true,recommended:true};
test('only the original bookmark description is adapted',()=>{
 const old='itab书签管理，更高效的管理您的书签，方便您的使用';
 assert.equal(widgetDescription('bookmarks',old),'使用浏览器自带的书签管理功能');
 assert.equal(widgetDescription('bookmarks','管理员自定义'), '管理员自定义');
 assert.equal(widgetDescription('other',old),old);
});
test('widget editor only accepts presentation fields, never component code or default personal config',()=>{
 assert.deepEqual(parseWidget(value),value);
 for(const v of [{...value,component:'arbitrary'},{...value,config:{}},{...value,requiresLogin:true},{...value,tier:'free'},{...value,icon:'javascript:1'},{...value,categories:['tool','tool']},{...value,sortOrder:-1}])assert.throws(()=>parseWidget(v),{status:400});
});
test('widget catalog uses native categories, public 12 and admin 20 pagination',()=>{
 assert.equal(parseWidgetQuery().size,12);assert.equal(parseWidgetQuery(undefined,true).size,20);
 assert.equal(parseWidgetQuery(new URLSearchParams('category=widget')).category,'');
 for(const q of ['page=0','size=51','category=unknown','sortKey=random'])assert.throws(()=>parseWidgetQuery(new URLSearchParams(q)),{status:400});
});
test('public and admin reads expose policy metadata without gating',async()=>{
 const row={id:'a',original:{requiresLogin:false,tier:'wrong'},name:'Clock',description:'',icon:'',categories:['tool'],requires_login:true,tier:'free'};
 const pool={query:async sql=>({rows:sql.includes('count(*)')?[{count:'1'}]:[row]})};
 const service=createWidgets({pool});
 assert.deepEqual((await service.listPublic()).data[0],{...row.original,_id:'a',name:'Clock',description:'',src:'',cover_image:'',categorys:['tool'],requiresLogin:true,tier:'free'});
 assert.equal((await service.random()).data[0].requiresLogin,true);
 let select;const db={query:async sql=>{if(sql.includes('count(*)'))return {rows:[{total:'1'}]};select=sql;return {rows:[{requiresLogin:true,tier:'free'}]}}};
 assert.deepEqual((await service.list(db,new URLSearchParams())).items,[{requiresLogin:true,tier:'free'}]);
 assert.match(select,/requires_login AS "requiresLogin",tier/);
});
test('public covers preserve configured images and use generated covers only for known entries',async()=>{
 const originals=[
  {component:'reader',cover_image:'/custom/reading.webp'},
  {component:'appcenter',cover_image:'  '},
  {component:'unregistered'},
  {component:'constructor'},
 ];
 const rows=originals.map((original,index)=>({id:String(index),original,name:'App',description:'',icon:'',categories:['tool']}));
 const pool={query:async sql=>({rows:sql.includes('count(*)')?[{count:String(rows.length)}]:rows})};
 const response=await createWidgets({pool}).listPublic();
 assert.deepEqual(response.data.map(row=>row.cover_image),[
  '/custom/reading.webp','/ddli.cn/app-covers/appcenter.webp',
  '','',
 ]);
 assert.equal(originals[1].cover_image,'  ');
});
test('widget public routes use local library without modifying unrelated providers',async()=>{
 let calls=0;const api=createPublic({origin:'http://127.0.0.1:18149',widgets:{listPublic:()=>{calls++;return {code:200,data:[]};},random:()=>({code:200,data:[]})}});
 const get=p=>api.handle(new Request('http://127.0.0.1:18149'+p));
 assert.equal((await get('/widget/list?category=tool')).status,200);assert.equal(calls,1);
 assert.equal((await get('/widget/list?category=invalid')).status,400);assert.equal(calls,1);
 assert.equal((await get('/widget/random')).status,200);assert.ok(api.paths.has('/wallpaper/video/list'));
});

test('native hidden exploration list uses discovery category alias',()=>{assert.equal(parseWidgetQuery(new URLSearchParams('category=discovery')).category,'');});

test('retired game hub cannot be republished and its old API does not fetch upstream',async()=>{
 const widgets=createWidgets({pool:{}});
 await assert.rejects(widgets.save({query:async()=>({rows:[{original:{component:'games'}}]})},'a'.repeat(24),value),{status:409});
 const api=createPublic({origin:'http://127.0.0.1:18149',fetchImpl:()=>{throw Error('Retired API reached upstream');}});
 assert.equal((await api.handle(new Request('http://127.0.0.1:18149/game/list'))).status,404);
});

test('retired widgets cannot be republished but remain editable while unpublished',async()=>{
 const widgets=createWidgets({pool:{}});
 for(const component of retiredComponents){
  let updated=false;
  const db={query:async sql=>{if(sql.startsWith('UPDATE')){updated=true;return {rows:[]}}return {rows:[{original:{component}}]}}};
  await assert.rejects(widgets.save(db,'a'.repeat(24),value),{status:409,message:'Retired widget cannot be published'});
  assert.equal(updated,false);
  await widgets.save(db,'a'.repeat(24),{...value,published:false});assert.equal(updated,true);
 }
});

test('external iframe widgets are hidden and cannot be published; native widgets remain publishable',async()=>{
 const queries=[],pool={query:async(sql,params)=>{queries.push({sql,params});return {rows:sql.includes('count(*)')?[{count:'0'}]:[]}}};
 const widgets=createWidgets({pool});
 await widgets.listPublic();await widgets.random();
 for(const query of queries)for(const component of externalIframeComponents)assert.ok(query.sql.includes("'"+component+"'"));
 for(const component of [...externalIframeComponents,'reader']){
  let updated=false;
  const db={query:async sql=>{if(sql.startsWith('UPDATE')){updated=true;return {rows:[]}}return {rows:[{original:{component}}]}}};
  if(component==='reader'){await widgets.save(db,'a'.repeat(24),value);assert.equal(updated,true);}
  else{await assert.rejects(widgets.save(db,'a'.repeat(24),value),{status:409});assert.equal(updated,false);await widgets.save(db,'a'.repeat(24),{...value,published:false});assert.equal(updated,true);}
 }
});

test('external iframeSrc cannot bypass publication, while same-origin paths remain valid',async()=>{
 const widgets=createWidgets({pool:{}});
 for(const [iframeSrc,blocked] of [['https://evil.example/',true],['//evil.example/',true],['/\\\\evil.example/',true],['/\t/evil.example/',true],['/\n/evil.example/',true],['/ local',true],['/path\x7f',true],['/aitab-assets/live/x',true],['/bing-assets/th',true],['/a/../aitab-assets/live/x',true],['/%61itab-assets/live/x',true],['/lightread/',false],['',false]]){
  let updated=false;
  const db={query:async sql=>sql.startsWith('UPDATE')?(updated=true,{rows:[]}):{rows:[{original:{component:'reader',iframeSrc}}]}};
  if(blocked)await assert.rejects(widgets.save(db,'a'.repeat(24),value),{status:409});
  else await widgets.save(db,'a'.repeat(24),value);
  assert.equal(updated,!blocked);
 }
});
