// Serve as a classic external script on the isolated runtime origin.
export function sdkScript(hostOrigin) {
  if(new URL(hostOrigin).origin!==hostOrigin)throw Error('Invalid SDK host origin');
  return `(() => {
'use strict';
const host=${JSON.stringify(hostOrigin)}, parentWindow=window.parent;
let initialize,init;const ready=new Promise(r=>{initialize=r;});const pending=new Map();
const failure=(method,reason,code)=>({errMsg:method+':fail '+reason,...(code===undefined?{}:{errCode:code})});
function call(method,options={}){
 const {success,fail,complete,...args}=options||{};
 const operation=Promise.resolve().then(()=>{
  if(!init)throw failure(method,'not ready');
  const fields={setStorage:['key','data','encrypt'],getStorage:['key','encrypt'],removeStorage:['key'],clearStorage:[],getStorageInfo:[],getWindowInfo:[],getLaunchOptions:[]}[method];
  if(Object.keys(args).some(k=>!fields.includes(k))||(fields.includes('key')&&(typeof args.key!=='string'||!args.key))||(args.encrypt!==undefined&&typeof args.encrypt!=='boolean'))throw failure(method,'invalid parameter',10001);
  if(method==='setStorage'){try{if(typeof args.data!=='string')throw Error();JSON.parse(args.data);}catch{throw failure(method,'invalid parameter',10001);}}
  if(method==='getLaunchOptions')return {...init.launchOptions,errMsg:method+':ok'};
  if(method==='getWindowInfo')return {...init.launchOptions.miniToolEnv.windowInfo,errMsg:method+':ok'};
  return new Promise((resolve,reject)=>{
   const id=crypto.randomUUID();const timer=setTimeout(()=>{pending.delete(id);reject(failure(method,'host unavailable'));},15000);
   pending.set(id,{resolve,reject,method,timer});parentWindow.postMessage({aitab:1,id,method,args,frameToken:init.frameToken},host);
  });
 });
 if(![success,fail,complete].some(fn=>typeof fn==='function'))return operation;
 operation.then(v=>{try{success?.(v);}finally{complete?.(v);}},e=>{try{fail?.(e);}finally{complete?.(e);}});
}
window.addEventListener('message',e=>{
 if(e.source!==parentWindow||e.origin!==host||e.data?.aitab!==1)return;
 const msg=e.data;
 if(msg.method==='aitab.init'){
  const a=msg.args;if(init||a?.sdkVersion!==1||!a.launchOptions?.miniToolEnv?.windowInfo||typeof a.frameToken!=='string'||!a.frameToken)return;
  init=a;initialize(a);return;
 }
 const p=pending.get(msg.id);if(!p||typeof msg.ok!=='boolean')return;
 pending.delete(msg.id);clearTimeout(p.timer);if(msg.ok)p.resolve({...msg.data,errMsg:p.method+':ok'});else p.reject(msg.err||failure(p.method,'host rejected'));
});
const miniTool={};for(const name of ['getLaunchOptions','getWindowInfo','setStorage','getStorage','getStorageInfo','removeStorage','clearStorage'])miniTool[name]=o=>call(name,o);
window.aitab=Object.freeze({ready,get launchOptions(){return init?.launchOptions;},miniTool:Object.freeze(miniTool),AI:Object.freeze({})});
window.addEventListener('contextmenu',e=>e.preventDefault());
parentWindow.postMessage({aitab:1,method:'aitab.hello'},host);
})();`;
}
