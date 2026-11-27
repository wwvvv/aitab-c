import test from 'node:test';
import assert from 'node:assert/strict';
import {createWebsites} from '../src/websites.mjs';
import {parseAdminWebsiteQuery} from '../src/website-contract.mjs';
import {createAdminHandler} from '../src/admin-handler.mjs';
import {filterUsers} from '../../../admin/apps/web-antd/src/views/ddli/user-filter.ts';

test('admin website queries validate independent filters and bounded pagination',()=>{
 assert.deepEqual(parseAdminWebsiteQuery(new URLSearchParams()),{q:'',category:'',status:'all',page:1,pageSize:20});
 assert.deepEqual(parseAdminWebsiteQuery(new URLSearchParams('q=%20AI%20&category=popular-only&status=unpublished&page=3&pageSize=100')),{q:'AI',category:'popular-only',status:'unpublished',page:3,pageSize:100});
 for(const query of ['page=0','page=10001','pageSize=101','pageSize=1.1','category=unknown','status=true','q='+'x'.repeat(121)])assert.throws(()=>parseAdminWebsiteQuery(new URLSearchParams(query)),{status:400});
});

test('admin website filtering uses parameterized membership, status, literal search and stable paging',async()=>{
 const calls=[],row={id:'one',name:'AI',categories:['ai','tech'],published:true};
 const db={async query(sql,values){calls.push({sql,values});return sql.startsWith('SELECT count')?{rows:[{total:'41'}]}:{rows:[row]};}};
 const service=createWebsites({pool:{}});
 assert.deepEqual(await service.list(db,new URLSearchParams('q=50%25&category=tech&status=published&page=3&pageSize=20')),{items:[row],total:41,page:3,pageSize:20});
 assert.deepEqual(calls[0].values,['tech','50%','published']);
 assert.deepEqual(calls[1].values,['tech','50%','published',20,40]);
 for(const {sql} of calls){assert.match(sql,/ANY\(categories\)/);assert.match(sql,/cardinality\(categories\)/);assert.match(sql,/position\(lower\(\$2\)/);assert.ok(!sql.includes('50%'));assert.ok(!sql.includes('documents'));}
 assert.match(calls[1].sql,/ORDER BY sort_order,name,id/);
 calls.length=0;
 const last=await service.list(db,new URLSearchParams('page=100&pageSize=20'));
 assert.equal(last.page,3);assert.equal(calls[1].values.at(-1),40);
 const empty=await service.list({query:async sql=>({rows:sql.startsWith('SELECT count')?[{total:0}]:[]})},new URLSearchParams('page=3'));
 assert.deepEqual(empty,{items:[],total:0,page:1,pageSize:20});
});

test('admin GET passes website query parameters without changing public or write routes',async()=>{
 let query;
 const origin='http://127.0.0.1:18149';
 const handle=createAdminHandler({origin,csrfSecret:'s'.repeat(40),admin:{async websites(token,params){assert.equal(token,'a'.repeat(43));query=params;return {items:[],total:0,page:1,pageSize:20};}}});
 const response=await handle(new Request(origin+'/dtab/admin/websites?q=abc&category=ai',{headers:{Cookie:'ddli_web_token='+'a'.repeat(43)}}));
 assert.equal(response.status,200);assert.equal(query.get('q'),'abc');assert.equal(query.get('category'),'ai');
 assert.deepEqual((await response.json()).data,{items:[],total:0,page:1,pageSize:20});
});

test('user filters match username or nickname, combine status, include enabled administrators and preserve rows',()=>{
 const users=[{username:'Admin',nickname:'站长',disabled:false,administrator:true},{username:'friend',nickname:'学习伙伴',disabled:true},{username:'demo',nickname:'朋友',disabled:false}];
 assert.deepEqual(filterUsers(users,'ADMIN','normal'),[users[0]]);
 assert.deepEqual(filterUsers(users,'伙伴','disabled'),[users[1]]);
 assert.deepEqual(filterUsers(users,'friend','normal'),[]);
 assert.deepEqual(filterUsers(users,'','normal'),[users[0],users[2]]);
 assert.deepEqual(filterUsers(users,'','all'),users);assert.equal(users.length,3);
});
