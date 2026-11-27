import test from 'node:test';
import assert from 'node:assert/strict';
import {createApplications} from '../src/applications.mjs';
import {createAppCenterStats} from '../src/app-center-stats.mjs';
import {externalIframeComponents} from '../src/external-iframe-components.mjs';

const id='web-'+'a'.repeat(24);
const value={name:'Example',description:'',url:'https://example.org/',icon:'',cover:'',media:[],tags:[],featured:false,published:false,sortOrder:0,allowIframe:true,showCursor:true};
test('web applications can be edited and unpublished but never published',async()=>{
 const calls=[],db={query:async(sql,params)=>{calls.push({sql,params});return {rowCount:1,rows:[{id}]}}};
 const apps=createApplications({pool:db});
 for(const allowIframe of [true,false])await assert.rejects(apps.save(db,id,{...value,published:true,allowIframe}),{status:409});
 assert.equal(calls.length,0);
 await apps.save(db,id,value);assert.equal(calls.length,1);assert.equal(calls[0].params[9],false);
});
test('public catalog excludes web and remote iframe apps without changing stored rows',async()=>{
 const calls=[],pool={query:async(sql,params)=>{calls.push({sql,params});return {rows:[{id:'b'.repeat(24),original:{component:'reader'},name:'Reader',description:'',icon:'',categories:[],requires_login:false,tier:'free',recommended:false}]}}};
 const catalog=await createApplications({pool}).publicCatalog();
 assert.deepEqual(catalog.catalog,[]);assert.equal(catalog.widgets[0].component,'reader');assert.equal(calls.length,1);
 for(const component of externalIframeComponents)assert.ok(calls[0].sql.includes("'"+component+"'"));
 assert.match(calls[0].sql,/original->>'insetType'/);
});
test('web additions and remote iframe additions are rejected by stats',async()=>{
 const pool={query:async(sql)=>{assert.ok(externalIframeComponents.every(component=>sql.includes("'"+component+"'")));return {rows:[]}}};
 const stats=createAppCenterStats({pool});
 await assert.rejects(stats.addApp(id),{status:404});
 await assert.rejects(stats.addApp('widget-'+'b'.repeat(24)),{status:404});
});
