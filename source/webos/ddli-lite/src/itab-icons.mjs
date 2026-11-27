import {readFile} from 'node:fs/promises';
import path from 'node:path';
// Self-hosted copies of public icons. Stored documents keep their original URLs;
// only outgoing JSON is mapped, and anything not mirrored stays external.
export const iconPrefix='/aitab-assets/';
const types={svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg',webp:'image/webp',gif:'image/gif',ico:'image/x-icon'};
const fileName=/^[a-f0-9]{32}\.(?:svg|png|jpg|webp|gif|ico)$/;
// A complete address inside JSON or front-end source, resize query included.
export const sourceUrl=/https?:\/\/files\.itab\.link\/[^"'`\s\\)#<>]+/g;
export const mirrorableUrl=/^https:\/\/files\.itab\.link\/[^?#\s${}]+\.(?:svg|png|jpe?g|webp|gif|ico)(?:\?[^#\s${}]*)?$/i;
// These files share the site origin, so a scripted SVG opened directly would run there.
const unsafeSvg=/<script|<foreignObject|<iframe|<embed|<object|\son[a-z]+\s*=|javascript:|href\s*=\s*["'](?!#|data:image\/)/i;
export function classifyIcon(bytes){
 if(!bytes.length||bytes.length>2_000_000)return null;
 const hex=bytes.subarray(0,4).toString('hex');
 if(hex==='89504e47')return 'png';
 if(hex.startsWith('ffd8ff'))return 'jpg';
 if(hex==='47494638')return 'gif';
 if(hex==='00000100')return 'ico';
 if(hex==='52494646'&&bytes.subarray(8,12).toString('latin1')==='WEBP')return 'webp';
 const text=bytes.toString('utf8');
 return /<svg[\s>]/i.test(text)&&!unsafeSvg.test(text)?'svg':null;
}
export function createIconMirror({manifest,directory,origin=''}){
 // An empty origin keeps the prefix site-relative, which the bundled front end needs
 // because one static build serves every local and deployed host.
 if(origin&&new URL(origin).origin!==origin)throw Error('ICON_ORIGIN_INVALID');
 const names=new Map(Object.entries(manifest));
 if([...names.values()].some(name=>!fileName.test(name)))throw Error('ICON_MANIFEST_INVALID');
 const known=new Set(names.values());
 const prefix=origin+iconPrefix;
 // A mirrored copy of the exact URL wins; otherwise a mirrored copy of the same file
 // without its resize query is used, since the query is kept after the local address.
 const local=url=>{
  const exact=url.replace(/^http:/,'https:'),cut=exact.indexOf('?');
  if(nameFor(exact))return prefix+nameFor(exact);
  return cut>0&&nameFor(exact.slice(0,cut))?prefix+nameFor(exact.slice(0,cut))+exact.slice(cut):url;
 };
 const spaced=[...names.keys()].filter(url=>url.includes(' ')&&mirrorableUrl.test(url.replace(/ /g,'%20')));
 const encodedNames=new Map(spaced.map(url=>[url.replace(/ /g,'%20'),names.get(url)]));
 const nameFor=url=>names.get(url)||encodedNames.get(url);
 const literal=text=>text.replace(/[.*+?^\${}()|[\]\\]/g,'\\$&');
 // Only explicitly reviewed keys need the whitespace exception. A boundary keeps
 // a known filename from rewriting an unrelated longer address.
 const spacedPattern=spaced.length?new RegExp(spaced.flatMap(url=>[url,url.replace(/^https:/,'http:')]).sort((a,b)=>b.length-a.length).map(literal).join('|'),'g'):null;
 const replaceSpaced=text=>!spacedPattern?text:text.replace(spacedPattern,(value,index,whole)=>{
  const following=whole.slice(index+value.length);
  if(following&&!/^["'\x60\s\\)#<>?]/.test(following))return value;
  return local(value);
 });
 const localize=text=>text.includes('files.itab.link/')?replaceSpaced(text).replace(sourceUrl,local):text;
 // Stored documents stay canonical: a saved desktop must not keep this site's origin.
 const originals=new Map([...names].map(([url,name])=>[prefix+name,url]));
 if(originals.size!==names.size)throw Error('ICON_MANIFEST_INVALID');
 const mirrored=new RegExp(prefix.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'[a-f0-9]{32}\\.(?:svg|png|jpg|webp|gif|ico)','g');
 const delocalize=text=>text.includes(prefix)?text.replace(mirrored,match=>originals.get(match)??match):text;
 return {localize,delocalize,
  // Original front-end files stay byte-identical on disk; only the copies served
  // from memory point at the mirror. Addresses built at run time are not touched.
  rewriteAssets(assets){
   const out=new Map(assets);
   for(const [name,bytes] of assets){
    if(!/\.(?:js|mjs|css|html)$/.test(name))continue;
    const text=bytes.toString('utf8'),next=localize(text);
    if(next!==text)out.set(name,Buffer.from(next));
   }
   return out;
  },
  // Adds no fields and keeps status; length headers go because the body changes.
  async localizeResponse(response){
   if(!/\bjson\b/i.test(response.headers.get('content-type')||'')||!response.body)return response;
   const headers=new Headers(response.headers);headers.delete('content-length');
   return new Response(localize(await response.text()),{status:response.status,headers});
  },
  // Only desktop saves are rewritten; the request is otherwise passed through untouched.
  async delocalizeRequest(request){
   if(new URL(request.url).pathname!=='/dtab/desktop'||request.method!=='PUT'||!request.body)return request;
   const headers=new Headers(request.headers);headers.delete('content-length');
   return new Request(request.url,{method:request.method,headers,body:delocalize(await request.text())});
  },
  async handle(request){
   const headers={'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
   if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{...headers,Allow:'GET, HEAD'}});
   const name=new URL(request.url).pathname.slice(iconPrefix.length);
   if(!known.has(name))return new Response(null,{status:404,headers});
   const bytes=await readFile(path.join(directory,'files',name));
   return new Response(request.method==='HEAD'?null:new Uint8Array(bytes),{headers:{...headers,'Content-Type':types[name.split('.').pop()],'Cache-Control':'public, max-age=31536000, immutable'}});
  }};
}
export async function loadIconMirror(directory,origin){
 return createIconMirror({manifest:JSON.parse(await readFile(path.join(directory,'manifest.json'),'utf8')),directory,origin});
}
