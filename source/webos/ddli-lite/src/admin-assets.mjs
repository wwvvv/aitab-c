import {readFile,readdir,realpath} from 'node:fs/promises';
import path from 'node:path';
export async function buildAdminAssets(directory){
 const root=await realpath(directory),files=new Map();let total=0;
 if(root!==path.resolve(directory))throw Error('Indirect admin directory');
 const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.woff2':'font/woff2','.webp':'image/webp'};
 async function walk(relative=''){
  for(const item of await readdir(path.join(root,relative),{withFileTypes:true})){
   if(item.isSymbolicLink())throw Error('Indirect admin asset');
   if(item.name.startsWith('.')||item.name.endsWith('.map'))continue;
   const name=relative+item.name;
   if(item.isDirectory())await walk(name+'/');else{
    if(!item.isFile())throw Error('Invalid admin asset type');
    const bytes=await readFile(path.join(root,name));total+=bytes.length;
    if(total>64*1024*1024||files.size>=3000)throw Error('Admin asset limit');
    files.set('/admin/'+name,{bytes,type:types[path.extname(name)]||'application/octet-stream'});
   }
  }
 }
 await walk();if(!files.has('/admin/index.html'))throw Error('Admin index missing');
 return files;
}
export async function loadAdminAssets(directory,origin){
 const files=await buildAdminAssets(directory);
 return request=>{
  const url=new URL(request.url),headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
  if(url.origin!==origin)return new Response(null,{status:403,headers});
  if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers});
  if(url.pathname==='/admin')return new Response(null,{status:308,headers:{...headers,Location:'/admin/'}});
  const item=files.get(url.pathname==='/admin/'?'/admin/index.html':url.pathname);
  if(!item)return new Response(null,{status:404,headers});
  return new Response(request.method==='HEAD'?null:new Uint8Array(item.bytes),{headers:{...headers,'Content-Type':item.type}});
 };
}
