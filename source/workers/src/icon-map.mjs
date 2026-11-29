// Translate image fields in display data. The mirror table is built with the
// static assets; the worker has no file system of its own.
const host = /https?:\/\/files\.itab\.link\/([^"'`\s\\)#<>]+)/g;
const prefix = '/aitab-assets/';
const mirrored = /\/aitab-assets\/([a-f0-9]{32}\.(?:svg|png|jpg|jpeg|webp|gif|ico))/g;
const livePrefix = '/aitab-assets/live/';
const liveMin = /^[A-Za-z0-9_-][A-Za-z0-9._~/-]{0,300}$/;
const emptyMaps={forward:new Map(),backward:new Map()};
const mapsCache=new WeakMap();
async function mapsFor(env){
 const binding=env.ASSETS;
 let maps=mapsCache.get(binding);
 if(maps)return maps;
 const response=await binding.fetch(new Request('https://assets.invalid/__worker/icon-map.json'));
 if(!response.ok)throw Error('ICON_MAP_UNAVAILABLE');
 const forward=new Map(),backward=new Map();
 for(const [key,name] of Object.entries(await response.json())){
   const original=key.startsWith('https://')?key:env.PUBLIC_PROXY.files+'/'+key.replace(/([?&])variant=/,`$1${env.PUBLIC_PROXY.params.variant}=`);
   forward.set(original,name);
 }
 for(const [url,name] of forward){const key=prefix+name;if(!backward.has(key))backward.set(key,url);}
 maps={forward,backward};mapsCache.set(binding,maps);return maps;
}
const canonical = url => url.replace(/^http:/, 'https:');
export async function mirroredAssetPath(target,env){
 const name=(await mapsFor(env)).forward.get(target);
 return name?prefix+name:null;
}

// A mirrored copy of the exact address wins; a copy of the same file without its
// resize query is used next, keeping that query after the local address. Anything
// left is proxied through this origin, so no request leaves for the upstream CDN.
function localizeOne(rest,forward) {
  const candidate = canonical('https://files.itab.link/' + rest);
  const exact = forward.get(candidate);
  if (exact) return prefix + exact;
  const cut = candidate.indexOf('?');
  const bare = cut > 0 ? forward.get(candidate.slice(0, cut)) : null;
  if (bare) return prefix + bare + candidate.slice(cut);
  const q = rest.indexOf('?');
  const pathname = q > 0 ? rest.slice(0, q) : rest;
  const query = q > 0 ? rest.slice(q) : '';
  if (!liveMin.test(pathname) || pathname.endsWith('/') || pathname.includes('..') || pathname.includes('//')) return null;
  if (!pathname.includes('/')) return null;
  // The extension download and other non-asset links keep their original host.
  if (pathname.startsWith('itabcrx/')) return null;
  // Resize queries name the same upstream object, so the path check ignores them
  // and the query is appended unchanged.
  if (query && !/^\?[A-Za-z0-9._~%=&,\/-]*$/.test(query)) return null;
  return livePrefix + pathname + query;
}

export function localizeText(text,maps=emptyMaps) {
  if (typeof text !== 'string') return text;
  if (text.includes('cn.bing.com/')) text = text.replace(/https?:\/\/cn\.bing\.com\/(?:\/?)th([?#])/g, (whole, sep) => '/bing-assets/th' + sep);
  if (!text.includes('files.itab.link/')) return text;
  return text.replace(host, (whole, rest) => localizeOne(rest,maps.forward) ?? whole);
}

export function delocalizeText(text,maps=emptyMaps) {
  if (typeof text !== 'string') return text;
  if (text.includes('/bing-assets/th')) text = text.replace(/\/bing-assets\/th([?#])/g, (whole, sep) => 'https://cn.bing.com/th' + sep);
  if (!text.includes('/aitab-assets/')) return text;
  return text
    .replace(mirrored, (whole, name) => maps.backward.get(prefix + name) ?? whole)
    .replace(new RegExp(livePrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[^"\'`\\s\\\\)#<>]*', 'g'), whole =>
      'https://files.itab.link/' + whole.slice(livePrefix.length));
}

const mediaFields = new Set([
 'src','imgSrc','icon','iconUrl','icon_url','avatar','cover','coverImage','cover_image',
 'raw','thumb','thumbnail','fullSrc','wallpaper','backgroundImage','bgColor','preview',
 'media','screenshots','mov_pic','pic','logo','image','imageUrl','urlbase','poster',
]);
const sourceMedia = /^(?:https?:\/\/(?:cn\.bing\.com\/|files\.itab\.link\/))/;
const localMedia = /^(?:\/bing-assets\/th[?#]|\/aitab-assets\/)/;

function mapMediaFields(value, match, convert, mapUrl, mapData) {
 if (!value || typeof value !== 'object') return false;
 const pending = [[value,false]];
 let changed = false;
 while (pending.length) {
  const [node,inherited] = pending.pop(), array = Array.isArray(node);
  for (const key in node) {
   if (!Object.hasOwn(node,key)) continue;
   const child = node[key], media = array ? inherited : mediaFields.has(key) || (mapUrl && key === 'url') || (mapData && node === value && key === 'data');
   if (child && typeof child === 'object') pending.push([child,media]);
   else if (media && typeof child === 'string' && match.test(child)) {
    const next = convert(child);
    if (next !== child) { node[key] = next; changed = true; }
   }
  }
 }
 return changed;
}

export function decodeDesktop(desktop,maps) {
 mapMediaFields(desktop,localMedia,value=>delocalizeText(value,maps));
}

export async function localizeResponse(response, select, mapUrl = false, mapData = false, env=null) {
 const type = response.headers.get('content-type') || '';
 if (!response.ok || !/\bjson\b/i.test(type) || !response.body || response.headers.has('content-disposition')) return response;
 const body = await response.text();
 const headers = response.headers;
 if (!body.includes('files.itab.link/') && !body.includes('cn.bing.com/')) return new Response(body,{status:response.status,headers});
 const value = JSON.parse(body),maps=env?await mapsFor(env):emptyMaps;
 if (!mapMediaFields(select(value),sourceMedia,text=>localizeText(text,maps),mapUrl,mapData)) return new Response(body,{status:response.status,headers});
 const localizedHeaders = new Headers(headers);
 localizedHeaders.delete('content-length');
 localizedHeaders.delete('etag');
 return new Response(JSON.stringify(value), {status:response.status,headers:localizedHeaders});
}
