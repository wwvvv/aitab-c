// Only the trusted desktop supplies userId and appId. IndexedDB transactions
// serialize quota updates across windows; no fallback to a shared JS cache.
const KEY_LIMIT=1048576,TOTAL_LIMIT=10*KEY_LIMIT;
const req=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
const complete=tx=>new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||Error('缓存操作中止'));});
function open(){
  const r=indexedDB.open('aitab-zip-local',1);
  r.onupgradeneeded=()=>{for(const name of ['items','totals','cryptoKeys'])r.result.createObjectStore(name);};
  return req(r);
}
async function cryptKey(db,ns,create){
  const existing=await req(db.transaction('cryptoKeys').objectStore('cryptoKeys').get(ns));
  if(existing||!create)return existing;
  const fresh=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const tx=db.transaction('cryptoKeys','readwrite'),done=complete(tx),s=tx.objectStore('cryptoKeys');
  const concurrent=await req(s.get(ns));if(!concurrent)s.put(fresh,ns);await done;return concurrent||fresh;
}
export async function zipStorage(userId,appId,method,args={}){
  if(!userId||!appId)throw Error('未登录');
  const ns=[userId,appId],key=args.key,encrypted=args.encrypt===true;
  if(!['setStorage','getStorage','getStorageInfo','removeStorage','clearStorage'].includes(method))throw Error('不支持此操作');
  if(!['getStorageInfo','clearStorage'].includes(method)&&(typeof key!=='string'||!key))throw Error('缓存键无效');
  const db=await open();
  try {
    let item;
    if(method==='setStorage'){
      if(typeof args.data!=='string')throw Error('缓存值必须是 JSON 字符串');
      JSON.parse(args.data);const bytes=new TextEncoder().encode(args.data);if(bytes.length>KEY_LIMIT)throw Error('单项缓存超限');
      item={encrypted,bytes:bytes.length,data:args.data};
      if(encrypted){const k=await cryptKey(db,ns,true);item.iv=crypto.getRandomValues(new Uint8Array(12));item.data=await crypto.subtle.encrypt({name:'AES-GCM',iv:item.iv},k,bytes);}
    }
    const write=method==='setStorage'||method==='removeStorage'||method==='clearStorage';
    const tx=db.transaction(['items','totals'],write?'readwrite':'readonly');const done=complete(tx);
    const items=tx.objectStore('items'),totals=tx.objectStore('totals'),id=[...ns,key];
    const range=IDBKeyRange.bound(ns,[...ns,[]],false,true);
    if(method==='clearStorage'){items.delete(range);totals.delete(ns);await done;return {};}
    if(method==='getStorageInfo'){
      const [keys,usedBytes]=await Promise.all([req(items.getAllKeys(range)),req(totals.get(ns))]);await done;
      return {keys:keys.map(k=>k[2]),usedBytes:usedBytes||0,limitBytes:TOTAL_LIMIT};
    }
    const old=await req(items.get(id));
    if(method==='getStorage'){
      await done;if(!old)return {data:''};if(old.encrypted!==encrypted)throw Error('缓存加密选项不匹配');
      if(!encrypted)return {data:old.data};
      const k=await cryptKey(db,ns,false);return {data:new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:old.iv},k,old.data))};
    }
    const used=await req(totals.get(ns))||0;
    const total=used-(old?.bytes||0)+(item?.bytes||0);
    if(total>TOTAL_LIMIT){await done;throw Error('应用缓存超限');}
    if(item)items.put(item,id);else items.delete(id);
    totals.put(total,ns);await done;return {};
  } finally {db.close();}
}
