// Guest-only browser library. Separate stores keep progress writes small.
import {READER_MAX_FILE_BYTES,READER_MAX_BOOKS,READER_MAX_LIBRARY_BYTES,READER_DEFAULT_PROGRESS,readerMetadata,readerProgress} from '../../reader-contract.mjs';
export function createGuestReader({indexedDB=globalThis.indexedDB,cryptoImpl=globalThis.crypto}={}){
 let opening;
 function database(){
  if(!indexedDB)return Promise.reject(Error('浏览器不允许本机存储，请检查隐私设置。'));
  return opening??=(new Promise((resolve,reject)=>{
   const request=indexedDB.open('ddli-reader-guest-v1',1);
   request.onupgradeneeded=()=>{const db=request.result;db.createObjectStore('books',{keyPath:'id'}).createIndex('sha256','sha256',{unique:true});db.createObjectStore('files');};
   request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>{db.close();opening=undefined;};resolve(db);};
   request.onerror=()=>reject(Error('本机书架无法打开，请检查浏览器存储权限。'));
  })).catch(error=>{opening=undefined;throw error;});
 }
 async function transaction(stores,mode,work){
  const db=await database();
  return new Promise((resolve,reject)=>{const tx=db.transaction(stores,mode);let result,failure;
   const set=value=>{result=value;};const fail=message=>{failure=Error(message);tx.abort();};
   tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(failure||Error(tx.error?.name==='QuotaExceededError'?'浏览器存储空间不足，请移除不需要的书籍。':'本机书架保存失败，请重试。'));
   try{work(tx,set,fail);}catch(error){failure=error;tx.abort();}
  });
 }
 return {
  async list(){return transaction(['books'],'readonly',(tx,set)=>{tx.objectStore('books').getAll().onsuccess=e=>set({books:e.target.result.sort((a,b)=>String(b.lastReadAt||b.createdAt).localeCompare(String(a.lastReadAt||a.createdAt)))});});},
  async upload(file,title,author){
   const metadata=readerMetadata({title,author:author||'',format:file.name.split('.').pop().toLowerCase()});
   if(!file.size||file.size>READER_MAX_FILE_BYTES)throw Error('单本书籍不能超过 15 MiB');
   const bytes=await file.arrayBuffer(),sha256=[...new Uint8Array(await cryptoImpl.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');
   return transaction(['books','files'],'readwrite',(tx,set,fail)=>{const books=tx.objectStore('books');books.getAll().onsuccess=e=>{
    const rows=e.target.result,previous=rows.find(x=>x.sha256===sha256);if(previous){set({book:previous,duplicate:true});return;}
    if(rows.length>=READER_MAX_BOOKS||rows.reduce((n,b)=>n+b.size,0)+file.size>READER_MAX_LIBRARY_BYTES){fail('本机书架最多 50 本、150 MiB，请先移除不需要的书籍。');return;}
    const now=new Date().toISOString(),book={id:cryptoImpl.randomUUID(),...metadata,size:file.size,sha256,progress:{...READER_DEFAULT_PROGRESS},createdAt:now,updatedAt:now,lastReadAt:null};
    books.add(book);tx.objectStore('files').add(bytes,book.id);set({book,duplicate:false});
   };});
  },
  file(id){return transaction(['files'],'readonly',(tx,set,fail)=>{tx.objectStore('files').get(id).onsuccess=e=>{if(!e.target.result){fail('本机书籍不存在。');return;}set(e.target.result);};});},
  progress(id,input){const progress=readerProgress(input);return transaction(['books'],'readwrite',(tx,set,fail)=>{const books=tx.objectStore('books');books.get(id).onsuccess=e=>{const book=e.target.result;if(!book){fail('本机书籍不存在。');return;}book.progress=progress;book.updatedAt=book.lastReadAt=new Date().toISOString();books.put(book);set({book});};});},
  remove(id){return transaction(['books','files'],'readwrite',(tx,set)=>{tx.objectStore('books').delete(id);tx.objectStore('files').delete(id);set({deleted:true});});}
 };
}
