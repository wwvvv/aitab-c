// Serve the fixed LightRead web build inside the existing local DDLI process.
import path from 'node:path';
import {readFile,stat} from 'node:fs/promises';
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.wasm':'application/wasm','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.ico':'image/x-icon','.woff':'font/woff','.woff2':'font/woff2','.ttf':'font/ttf','.ogg':'audio/ogg','.m4a':'audio/mp4','.txt':'text/plain; charset=utf-8'};
export function createLightReadAssets(directory){
 const root=path.resolve(directory);
 return async request=>{
  const url=new URL(request.url);
  if(url.pathname==='/lightread')return Response.redirect(new URL('/lightread/'+url.search,url),302);
  if(!url.pathname.startsWith('/lightread/'))return null;
  if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405});
  let relative;try{relative=decodeURIComponent(url.pathname.slice('/lightread/'.length))||'index.html';}catch{return new Response(null,{status:400});}
  const filename=path.resolve(root,relative);
  if(!filename.startsWith(root+path.sep)||relative.includes('\\')||relative.split('/').some(p=>p.startsWith('.')))return new Response(null,{status:404});
  try{
   if(!(await stat(filename)).isFile())return new Response(null,{status:404});
   const headers={'Content-Type':mime[path.extname(filename)]||'application/octet-stream','X-Content-Type-Options':'nosniff','Cache-Control':relative.startsWith('assets/')?'public, max-age=31536000, immutable':'no-cache'};
   if(relative==='sw.js')headers['Service-Worker-Allowed']='/lightread/';
   return new Response(request.method==='HEAD'?null:await readFile(filename),{headers});
  }catch(error){if(error.code==='ENOENT')return new Response(null,{status:404});throw error;}
 };
}
