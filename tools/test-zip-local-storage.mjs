import http from 'node:http';
import {readFile} from 'node:fs/promises';
const module=await readFile(new URL('../source/webos/ddli-lite/src/browser/zip-storage.mjs',import.meta.url));
const html=`<!doctype html><meta charset="utf-8"><title>Local IndexedDB acceptance</title><output>running</output><script type="module">
import {zipStorage} from '/zip-storage.mjs';
const u=crypto.randomUUID(),v=crypto.randomUUID(),a='fixture.a',b='fixture.b';const op=(m,args={},user=u,app=a)=>zipStorage(user,app,m,args);const check=(v,s)=>{if(!v)throw Error(s);};
try {
 await op('setStorage',{key:'x',data:'"你好"',encrypt:true});check((await op('getStorage',{key:'x',encrypt:true})).data==='"你好"','encrypted round trip');
 check((await op('getStorage',{key:'x'},v)).data===''&&(await op('getStorage',{key:'x'},u,b)).data==='','isolation');
 let denied=false;try{await op('getStorage',{key:'x'});}catch{denied=true;}check(denied,'encrypt mismatch');
 const full=JSON.stringify('a'.repeat(1048574));for(let i=0;i<9;i++)await op('setStorage',{key:'q'+i,data:full});
 denied=false;try{await op('setStorage',{key:'q9',data:full});}catch{denied=true;}check(denied,'total quota');
 const i=await op('getStorageInfo');check(i.usedBytes===9*1048576+8&&i.keys.length===10,'accounting');
 await op('setStorage',{key:'x',data:'"keep"'},v);await op('clearStorage');check((await op('getStorageInfo')).usedBytes===0&&(await op('getStorage',{key:'x'},v)).data==='"keep"','clear isolation');
 await op('setStorage',{key:'max',data:full});
 denied=false;try{await op('setStorage',{key:'max',data:JSON.stringify('a'.repeat(1048575))});}catch{denied=true;}check(denied,'per-key quota');
 for(let n=1;n<10;n++)await op('setStorage',{key:'max'+n,data:full});
 check((await op('getStorageInfo')).usedBytes===10*1048576,'total quota boundary');
 await op('removeStorage',{key:'max'});check((await op('getStorage',{key:'max'})).data==='','removed key');
 await op('clearStorage');await op('clearStorage',{},v);
 document.querySelector('output').textContent='PASS: encryption, isolation, quota, byte count and scoped clear';
} catch(e){document.querySelector('output').textContent='FAIL: '+e.message;}
</script>`;
const server=http.createServer((q,s)=>{if(q.url==='/zip-storage.mjs')s.writeHead(200,{'Content-Type':'application/javascript'}).end(module);else if(q.url==='/')s.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(html);else s.writeHead(404).end();});
server.listen(0,'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port+'/'));
