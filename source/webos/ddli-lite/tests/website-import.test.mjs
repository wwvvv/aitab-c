import test from 'node:test';import assert from 'node:assert/strict';
import {prepareOriginalWebsites,originalWebsiteId} from '../../../../tools/import-original-websites.mjs';
const item=(id,overrides={},categories=['ai','tech'])=>({originalId:id,original:{name:'示例',url:'https://example.com/',imgSrc:'https://example.com/icon.svg',description:'原版介绍',backgroundColor:'#fff',...overrides},memberships:[{category:'',rank:12},...categories.map(category=>({category,rank:0}))]});
test('original data keeps multi-category membership, global order, icon background and stable IDs',()=>{
 const a=prepareOriginalWebsites({websites:[item('original-one')]});assert.equal(a.websites.length,1);const w=a.websites[0];assert.deepEqual(w.categories,['ai','tech']);assert.equal(w.sortOrder,12);assert.equal(w.backgroundColor,'#fff');assert.equal(w.id,originalWebsiteId('original-one'));assert.equal(prepareOriginalWebsites({websites:[item('original-one')]}).websites[0].id,w.id);
});
test('original internal entries are excluded; ordinary missing-scheme URL is normalized',()=>{
 const result=prepareOriginalWebsites({websites:[item('1',{url:'aitab://add'}),item('2',{url:'chrome://history/'}),item('3',{url:'www.example.com/path'})]});assert.equal(result.excluded.length,2);assert.equal(result.websites.length,1);assert.equal(result.websites[0].url,'https://www.example.com/path');
});
test('long original text is not truncated, whitespace is cleaned and empty name uses hostname',()=>{
 const result=prepareOriginalWebsites({websites:[item('1',{name:'n'.repeat(128),description:'x'.repeat(843)}),item('2',{name:'\t ',description:'a\n b\t c'},[])]});assert.equal(result.websites[0].name.length,128);assert.equal(result.websites[0].description.length,843);assert.equal(result.websites[1].name,'example.com');assert.equal(result.websites[1].description,'a b c');assert.deepEqual(result.websites[1].categories,[]);
});
test('duplicate original IDs are rejected rather than silently inserting twice',()=>{
 assert.throws(()=>prepareOriginalWebsites({websites:[item('same'),item('same')]}));
});
test('original hex backgrounds, including a provider typo, remain source-faithful',()=>{
 assert.equal(prepareOriginalWebsites({websites:[item('color',{backgroundColor:'#fffff'})]}).websites[0].backgroundColor,'#fffff');
});
