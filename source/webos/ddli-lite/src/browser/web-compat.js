// Web-only compatibility. Does not grant extension permissions or access browser data.
(() => {
  const chrome = globalThis.chrome ||= {};
  if (chrome.runtime?.id) return;
  const event = () => {const listeners=new Set();return {addListener:f=>listeners.add(f),removeListener:f=>listeners.delete(f),hasListener:f=>listeners.has(f),emit:(...args)=>listeners.forEach(f=>f(...args))};};
  const changed=event(), data={};
  const complete=(value,callback)=>{if(typeof callback==='function')queueMicrotask(()=>callback(value));return Promise.resolve(value);};
  const local={
    get(keys,callback){const wanted=keys==null?Object.keys(data):typeof keys==='string'?[keys]:Array.isArray(keys)?keys:Object.keys(keys);const out={};for(const key of wanted)if(Object.hasOwn(data,key))out[key]=structuredClone(data[key]);else if(keys&&typeof keys==='object'&&!Array.isArray(keys))out[key]=keys[key];return complete(out,callback);},
    set(values,callback){const changes={};for(const [key,value] of Object.entries(values)){changes[key]={oldValue:data[key],newValue:value};data[key]=structuredClone(value);}changed.emit(changes,'local');return complete(undefined,callback);},
    remove(keys,callback){const changes={};for(const key of typeof keys==='string'?[keys]:keys){changes[key]={oldValue:data[key]};delete data[key];}changed.emit(changes,'local');return complete(undefined,callback);},
    getKeys:callback=>complete(Object.keys(data),callback),onChanged:changed
  };
  chrome.storage={local,onChanged:changed};
  chrome.runtime={onMessage:event(),OnInstalledReason:{INSTALL:'install'},getURL:p=>new URL(p,location.origin).href,
    sendMessage(message,callback){
      if(message.type==='getAllPermissions')return complete({permissions:[],origins:[]},callback);
      if(['searchBookmarks','getAllCommands'].includes(message.type))return complete([],callback);
      if(message.type==='getInstallReason')return complete(chrome.runtime.OnInstalledReason.INSTALL,callback);
      if(message.type==='openUrl') {const url=new URL(message.url,location.origin);if(!['http:','https:'].includes(url.protocol))return complete({ok:false},callback);window.open(url.href,'_blank','noopener,noreferrer');return complete({ok:true},callback);}
      return complete({ok:false,reason:'WEB_EXTENSION_FEATURE_UNAVAILABLE'},callback);
    }};
  chrome.permissions={contains:(_,cb)=>complete(false,cb),request:(_,cb)=>complete(false,cb),getAll:cb=>complete({permissions:[],origins:[]},cb)};
  chrome.commands={getAll:cb=>complete([],cb)};
})();
