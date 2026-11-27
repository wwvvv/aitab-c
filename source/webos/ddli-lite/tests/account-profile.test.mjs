import test from 'node:test';
import assert from 'node:assert/strict';
import {createProfileComponent,profileRequest} from '../src/browser/account-profile.mjs';
import {createSessionClient} from '../src/browser/session-client.mjs';

const h=(type,props,children)=>({type,props,children});
const Button=Symbol('Button'),Input=Symbol('Input');
function component(){
 const definition=createProfileComponent(h,Button,Input);
 const vm={...definition.data(),identity:'member-1',$refs:{},$nextTick:fn=>fn(),$emit(){}};
 for(const [name,method] of Object.entries(definition.methods))vm[name]=method.bind(vm);
 return {definition,vm};
}

test('profile request checks identity and sends current CSRF token for avatar',async()=>{
 const calls=[];const user={userId:'member-1',username:'member'};
 const fetchImpl=async(path,options)=>{calls.push([path,options]);return {ok:true,json:async()=>path.endsWith('/session')?{code:200,data:{authenticated:true,user,csrfToken:'token'}}:{code:200}}};
 assert.deepEqual(await profileRequest('member-1','profile',{avatar:'data:image/png;base64,AA=='},{fetchImpl,guard:{check(){}}}),user);
 assert.equal(calls[1][0],'/dtab/auth/profile');
 assert.equal(calls[1][1].headers['X-Dtab-CSRF'],'token');
 assert.deepEqual(JSON.parse(calls[1][1].body),{avatar:'data:image/png;base64,AA=='});
 await assert.rejects(profileRequest('other','profile',{nickname:'x'},{fetchImpl,guard:{check(){}}}),/账号已切换/);
});

test('avatar is cropped and reduced to server PNG limit before upload',async()=>{
 const original={fetch:globalThis.fetch,Image:globalThis.Image,document:globalThis.document,create:URL.createObjectURL,revoke:URL.revokeObjectURL};
 const sizes=[],calls=[];let revoked=false;
 try{
  URL.createObjectURL=()=> 'blob:test';URL.revokeObjectURL=()=>{revoked=true};
  globalThis.Image=class {naturalWidth=400;naturalHeight=200;set src(value){queueMicrotask(()=>this.onload())}};
  const canvas={width:0,height:0,getContext:()=>({clearRect(){},drawImage(...args){sizes.push(args)}}),toDataURL(){return 'data:image/png;base64,'+'A'.repeat(this.width===128?44000:100)}};
  globalThis.document={createElement:()=>canvas};
  const user={userId:'member-1',username:'member',avatar:'data:image/png;base64,AAAA'};
  globalThis.fetch=async(path,options)=>{calls.push([path,options]);return {ok:true,json:async()=>path.endsWith('/session')?{code:200,data:{authenticated:true,user,csrfToken:'token'}}:{code:200}}};
  const {vm}=component();
  await vm.uploadAvatar({raw:{type:'image/jpeg',size:100}});
  assert.equal(revoked,true);assert.equal(vm.error,'');
  assert.equal(sizes.length,2);assert.deepEqual(sizes[0].slice(1,5),[100,0,200,200]);
  const request=calls.find(([path])=>path.endsWith('/profile'));
  assert.ok(JSON.parse(request[1].body).avatar.length<=43714);
 }finally{globalThis.fetch=original.fetch;globalThis.Image=original.Image;globalThis.document=original.document;URL.createObjectURL=original.create;URL.revokeObjectURL=original.revoke}
});

test('invalid avatar type never sends a request',async()=>{
 const {vm}=component();await vm.uploadAvatar({raw:{type:'image/svg+xml',size:10}});
 assert.match(vm.error,/请选择/);assert.equal(vm.busy,false);
});

test('profile failures expose known causes but not network or server details',async()=>{
 const saved=globalThis.fetch;
 try{
  const {vm}=component();
  globalThis.fetch=async()=>{throw Error('Failed to fetch')};
  await vm.load();assert.equal(vm.error,'个人信息加载失败，请重试');
  vm.nickname='新昵称';await vm.saveNickname();assert.equal(vm.error,'昵称保存失败，请重试');
  const session={code:200,data:{authenticated:true,user:{userId:'member-1'},csrfToken:'token'}};
  for(const [status,action,expected] of [[400,'password','当前密码不正确，或新密码不符合要求'],[400,'profile','昵称或头像不符合要求'],[429,'profile','操作过于频繁，请稍后再试'],[500,'profile','保存失败，请重试']]){
   const fetchImpl=async path=>path.endsWith('/session')?Response.json(session):Response.json({code:status,msg:'sensitive backend detail'},{status});
   await assert.rejects(profileRequest('member-1',action,{}, {fetchImpl,guard:{check(){}}}),error=>error.message===expected);
  }
 }finally{globalThis.fetch=saved}
});

test('account deletion preserves actionable status without trusting the server message',async()=>{
 for(const [status,code] of [[400,'DDLI_DELETE_PASSWORD'],[403,'DDLI_DELETE_FORBIDDEN'],[409,'DDLI_DELETE_FILES']]){
  const fetchImpl=async path=>path.endsWith('/session')?Response.json({code:200,data:{authenticated:true,user:{userId:'member-1'},csrfToken:'token'}}):Response.json({code:status,msg:'sensitive backend detail'},{status});
  const client=createSessionClient({fetchImpl});await client.refresh();
  await assert.rejects(client.deleteAccount('password'),error=>error.code===code&&error.status===status);
 }
});
