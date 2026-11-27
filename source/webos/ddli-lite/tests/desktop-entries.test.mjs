import test from 'node:test';
import assert from 'node:assert/strict';
import {ensureDesktopEntries,containsProtectedDesktopEntry,filterDesktopMenu} from '../src/desktop-entries.mjs';

test('adds missing native entries without moving existing items',()=>{
 const item={id:'custom',type:'icon',pos:{x:3,y:4}},nav=[{id:'home',children:[item]}];
 const result=ensureDesktopEntries(nav);
 assert.equal(result[0].children[0],item);
 assert.deepEqual(result[0].children.slice(1).map(x=>x.name),['设置','添加图标','官方网站','产品反馈']);
 assert.equal(result[0].children[2].type,'icon');
 assert.equal(result[0].children[2].url,'aitab://add');
 assert.equal(result[0].children[2].src,'/aitab-assets/live/icons/add.svg');
 assert.equal(result[0].children[3].url,'https://aitab.de');
 assert.equal(result[0].children[4].url,'aitab://feedback');
 assert.equal(result[0].children[4].src,'/ddli.cn/feedback-icon.svg');
 assert.equal(ensureDesktopEntries(result),result);
 assert.equal(nav[0].children.length,1);
 const legacy=[{children:[{id:'user-add',type:'icon',url:'aitab://add',name:'添加应用'}]}];
 assert.equal(ensureDesktopEntries(legacy)[0].children[0].name,'添加图标');
});
test('recognizes nested entries and protects their containers',()=>{
 const settings={url:'aitab://setting'},center={id:'ddli-desktop-app-center',type:'icon',url:'aitab://add',name:'添加图标',src:'/aitab-assets/live/icons/add.svg'},site={id:'ddli-desktop-official'},feedback={id:'ddli-desktop-feedback',type:'icon',url:'aitab://feedback',name:'产品反馈',src:'/ddli.cn/feedback-icon.svg'};
 const folder={type:'folder',children:[settings,center,site,feedback]},nav=[{children:[folder]}];
 assert.equal(ensureDesktopEntries(nav),nav);
 assert.equal(containsProtectedDesktopEntry(folder),true);
 assert.equal(containsProtectedDesktopEntry({children:[{url:'https://example.com'}]}),false);
 assert.equal(containsProtectedDesktopEntry({name:'官方网站',url:'https://aitab.de'}),false);
 const card={id:'custom-center',component:'appcenter',size:'2x4'};
 const withCard=ensureDesktopEntries([{children:[card]}])[0].children;
 assert.equal(withCard[0],card);assert.ok(withCard.some(item=>item.id==='ddli-desktop-app-center'&&item.url==='aitab://add'));
});
test('migrates the fixed card in place and preserves other add tiles and empty groups',()=>{
 const pos={x:3,y:5},card={id:'ddli-desktop-app-center',type:'component',component:'appcenter',config:{},size:'1x1',pos};
 const original={id:'original-add',type:'icon',url:'aitab://add'},empty={id:'empty',children:[]};
 const nav=[{children:[original,{id:'folder',children:[card]}]},empty];
 const result=ensureDesktopEntries(nav),folder=result[0].children.find(item=>item.id==='folder'),plus=folder.children[0];
 assert.equal(plus.id,card.id);assert.equal(plus.type,'icon');assert.equal(plus.url,'aitab://add');assert.equal(plus.pos,pos);
 assert.equal('component' in plus,false);assert.equal(result[0].children[0],original);
 assert.equal(result[1],empty);assert.equal(result[1].children,empty.children);
 assert.equal(ensureDesktopEntries(result),result);
 assert.equal(nav[0].children[0],original);assert.equal(card.component,'appcenter');
});
test('restores feedback in its existing position without duplicating it',()=>{
 const pos={x:2,y:3},old={id:'ddli-desktop-feedback',type:'component',component:'old',pos};
 const nav=[{children:[{id:'folder',children:[old]}]}],result=ensureDesktopEntries(nav);
 const feedback=result[0].children[0].children[0];
 assert.equal(feedback.pos,pos);assert.equal(feedback.type,'icon');assert.equal(feedback.name,'产品反馈');
 assert.equal(feedback.url,'aitab://feedback');assert.equal('component' in feedback,false);
 assert.equal(result[0].children.filter(item=>item.id==='ddli-desktop-feedback').length,0);
 assert.equal(ensureDesktopEntries(result),result);assert.equal(old.component,'old');
});
test('preserves a user-created native add tile when adding the fixed slot',()=>{
 const original={id:'old-add',type:'icon',url:'aitab://add',pos:{x:1,y:2}};
 const result=ensureDesktopEntries([{children:[original]}]);
 assert.equal(result[0].children[0],original);
 assert.ok(result[0].children.some(item=>item.id==='ddli-desktop-app-center'));
});

test('web links can open in tabs; protected items cannot be removed from either menu',()=>{
 const actions=['open','del','layout'].map(key=>({key}));
 const visible=entry=>filterDesktopMenu(entry,actions).map(action=>action.key);
 assert.deepEqual(visible({id:'ddli-desktop-official',type:'icon',url:'https://aitab.de'}),['open','layout']);
 assert.deepEqual(visible({type:'text',url:'https://example.com'}),['open','del','layout']);
 assert.deepEqual(visible({type:'icon',url:'aitab://setting'}),['layout']);
 assert.deepEqual(visible({type:'folder',children:[{id:'ddli-desktop-app-center'}]}),['layout']);
 assert.deepEqual(visible({type:'folder',children:[{id:'ddli-desktop-feedback'}]}),['layout']);
 for(const item of [{type:'component',url:'https://example.com'},{type:'icon',url:'javascript:void(0)'},{type:'icon',url:'https://'}])
  assert.deepEqual(visible(item),['del','layout']);
});
