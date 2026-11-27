import test from 'node:test';
import assert from 'node:assert/strict';
import {createAdmin} from '../src/admin.mjs';
function fixture(){
 const updates=[];
 const db={release(){},async query(sql,args){
  if(sql.startsWith('UPDATE aitab_lite.site_settings')){updates.push({sql,args});return {rowCount:1,rows:[{revision:2}]};}
  return {rowCount:1,rows:[{member_id:'admin',id:'admin'}]};
 }};
 return {updates,admin:createAdmin({pool:{connect:async()=>db}})};
}
test('settings distinguishes omitted template from explicit reset to bundled default',async()=>{
 const f=fixture(),token='x'.repeat(43);
 await f.admin.saveSettings(token,{expectedRevision:1,registrationOpen:false});
 assert.equal(f.updates[0].args[3],false);
 await f.admin.saveSettings(token,{expectedRevision:2,defaultDesktop:null});
 assert.equal(f.updates[1].args[2],null);assert.equal(f.updates[1].args[3],true);
 assert.match(f.updates[1].sql,/CASE WHEN \$4::boolean THEN \$3::jsonb ELSE default_desktop END/);
 await assert.rejects(f.admin.saveSettings(token,{expectedRevision:3,defaultDesktop:{bad:true}}),e=>e.status===400);
 assert.equal(f.updates.length,2);
});

test('a stored default must also satisfy the template reader unionConfig contract',async()=>{
 const f=fixture(),token='x'.repeat(43),desktop={schemaVersion:1,navConfig:[],baseConfig:{}};
 for(const unionConfig of [null,{},'wrong',4]){
  await assert.rejects(f.admin.saveSettings(token,{expectedRevision:1,defaultDesktop:{...desktop,unionConfig}}),e=>e.status===400);
  assert.equal(f.updates.length,0,'Invalid template must not be written');
 }
 await f.admin.saveSettings(token,{expectedRevision:1,defaultDesktop:desktop});
 await f.admin.saveSettings(token,{expectedRevision:2,defaultDesktop:{...desktop,unionConfig:[]}});
 assert.equal(f.updates.length,2,'Omitted unionConfig and an array remain supported');
});

test('site basics use the existing settings revision and never reset desktop or registration implicitly',async()=>{
 const f=fixture(),token='x'.repeat(43),siteBasics={name:'本站',icon:'',description:'简介',helpUrl:'https://example.com/help',contactUrl:''};
 await f.admin.saveSettings(token,{expectedRevision:1,siteBasics});
 assert.equal(f.updates[0].args[1],null);assert.equal(f.updates[0].args[3],false);
 assert.deepEqual(JSON.parse(f.updates[0].args[4]),siteBasics);
 assert.match(f.updates[0].sql,/site_basics=COALESCE\(\$5::jsonb,site_basics\)/);
 await f.admin.saveSettings(token,{expectedRevision:2,defaultDesktop:null});
 assert.equal(f.updates[1].args[4],null);
 for(const siteBasics of [null,{}, {name:'bad'}])await assert.rejects(f.admin.saveSettings(token,{expectedRevision:3,siteBasics}),e=>e.status===400);
 assert.equal(f.updates.length,2);
});
