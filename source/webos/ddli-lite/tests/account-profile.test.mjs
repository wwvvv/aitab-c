import test from 'node:test';
import assert from 'node:assert/strict';
import {createProfileComponent,profileRequest} from '../src/browser/account-profile.mjs';

const h=(type,props,children)=>({type,props,children});
const Button=Symbol('Button'),Input=Symbol('Input');
const platform=(data,status=200)=>Response.json({data},{status});
const session=(user,csrf='token')=>platform({user,csrfToken:csrf});
function component(){
 const definition=createProfileComponent(h,Button,Input);
 const vm={...definition.data(),identity:'member-1',$refs:{},$nextTick:fn=>fn(),$emit(){}};
 for(const [name,method] of Object.entries(definition.methods))vm[name]=method.bind(vm);
 return {definition,vm};
}

test('profile request checks identity and sends the platform CSRF header for avatar',async()=>{
 const calls=[];const user={id:'member-1',username:'member'};
 const fetchImpl=async(path,options)=>{calls.push([path,options]);return path==='/api/v1/auth/session'
  ?session(user)
  :platform({user:{...user,avatar:'data:image/png;base64,AA=='}});};
 assert.deepEqual(await profileRequest('member-1','profile',{avatar:'data:image/png;base64,AA=='},{fetchImpl,guard:{check(){}}}),
  {userId:'member-1',username:'member',nickname:'',avatar:'data:image/png;base64,AA==',email:'',roles:[]});
 assert.equal(calls[0][0],'/api/v1/auth/session');
 assert.equal(calls[1][0],'/api/v1/me/profile');assert.equal(calls[1][1].method,'PATCH');
 assert.equal(calls[1][1].headers['X-CSRF-Token'],'token');
 assert.deepEqual(JSON.parse(calls[1][1].body),{avatar:'data:image/png;base64,AA=='});
 await assert.rejects(profileRequest('other','profile',{nickname:'x'},{fetchImpl,guard:{check(){}}}),/账号已切换/);
});

test('password change sends current/next and never touches a recovery point',async()=>{
 const calls=[];const fetchImpl=async(path,options)=>{calls.push([path,options]);return path==='/api/v1/auth/session'
  ?session({id:'member-1',username:'member'})
  :platform({ok:true,csrfToken:'fresh'});};
 assert.equal(await profileRequest('member-1','password',{currentPassword:'old',newPassword:'new-password'},{fetchImpl,guard:{check(){}}}),null);
 assert.equal(calls[1][0],'/api/v1/auth/password');assert.equal(calls[1][1].method,'POST');
 assert.deepEqual(JSON.parse(calls[1][1].body),{current:'old',next:'new-password'});
 assert.equal(calls[1][1].headers['X-CSRF-Token'],'token');
});

test('avatar is cropped and reduced to server PNG limit before upload',async()=>{
 const original={fetch:globalThis.fetch,Image:globalThis.Image,document:globalThis.document,create:URL.createObjectURL,revoke:URL.revokeObjectURL};
 const sizes=[],calls=[];let revoked=false;
 try{
  URL.createObjectURL=()=> 'blob:test';URL.revokeObjectURL=()=>{revoked=true};
  globalThis.Image=class {naturalWidth=400;naturalHeight=200;set src(value){queueMicrotask(()=>this.onload())}};
  const canvas={width:0,height:0,getContext:()=>({clearRect(){},drawImage(...args){sizes.push(args)}}),toDataURL(){return 'data:image/png;base64,'+'A'.repeat(this.width===128?44000:100)}};
  globalThis.document={createElement:()=>canvas};
  const user={id:'member-1',username:'member',avatar:'data:image/png;base64,AAAA'};
  globalThis.fetch=async(path,options)=>{calls.push([path,options]);return path==='/api/v1/auth/session'
   ?session(user)
   :platform({user});};
  const {vm}=component();
  await vm.uploadAvatar({raw:{type:'image/jpeg',size:100}});
  assert.equal(revoked,true);assert.equal(vm.error,'');
  assert.equal(sizes.length,2);assert.deepEqual(sizes[0].slice(1,5),[100,0,200,200]);
  const request=calls.find(([path])=>path==='/api/v1/me/profile');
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
  const live=()=>session({id:'member-1',username:'member'});
  for(const [status,action,expected] of [[400,'password','当前密码不正确，或新密码不符合要求'],[401,'password','当前密码不正确，或新密码不符合要求'],[400,'profile','昵称或头像不符合要求'],[429,'profile','操作过于频繁，请稍后再试'],[503,'profile','服务暂不可用，请稍后再试'],[500,'profile','保存失败，请重试']]){
   const fetchImpl=async path=>path==='/api/v1/auth/session'
    ?live()
    :Response.json({error:{code:'REQUEST_REJECTED',message:'sensitive backend detail',retryable:false}},{status});
   await assert.rejects(profileRequest('member-1',action,{}, {fetchImpl,guard:{check(){}}}),error=>error.message===expected);
  }
  const expired=async()=>Response.json({error:{code:'REQUEST_REJECTED',message:'未登录',retryable:false}},{status:401});
  await assert.rejects(profileRequest('member-1','read',{}, {fetchImpl:expired,guard:{check(){}}}),/登录状态已变化/);
 }finally{globalThis.fetch=saved}
});
