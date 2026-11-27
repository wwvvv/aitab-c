import {retiredComponents} from './retired-components.mjs';

// These are the six registration surfaces in the verified 2.3.31 inventory.
// Original modules remain available to their static dependants.
const surfaces=Object.freeze({
 '/chunks/main-Cgoff0cd.js':{base:'../DialogApp/app/',suffix:'/icon/icon.vue',kind:'lazy'},
 '/chunks/index-CaxvhvYs.js':{base:'../DialogApp/app/',suffix:'/icon/icon.vue',kind:'lazy'},
 '/chunks/staleAssetReload.lazy-DfOSkU9D.js':{base:'./app/',suffix:'/icon/icon.vue',kind:'map'},
 '/chunks/widget-icon-item-B0VcAN_r.js':{base:'../../DialogApp/app/',suffix:'/icon/icon.vue',kind:'lazy'},
 '/chunks/index-DVIbFOB3.js':{base:'./app/',suffix:'/index.vue',kind:'lazy'},
 '/chunks/app-BFeJIycl.js':{base:'../src/views/DialogApp/app/',suffix:'/Content.vue',kind:'lazy'},
});
export const retiredRegistryPaths=Object.freeze(Object.keys(surfaces));

export function adaptRetiredRegistry(path,bytes){
 const surface=Object.hasOwn(surfaces,path)&&surfaces[path];
 if(!surface)throw Error('RETIRED_REGISTRY_PATH');
 let source=bytes.toString();
 for(const id of retiredComponents){
  const seam=JSON.stringify(surface.base+id+surface.suffix)+':';
  let start=source.indexOf(seam);
  if(start<0)continue;
  if(source.indexOf(seam,start+seam.length)!==-1)throw Error('RETIRED_REGISTRY_CHANGED');
  const value=source.slice(start+seam.length);
  const entry=surface.kind==='map'
   ? /^[A-Za-z_$][\w$]*(?=[,}])/.exec(value)
   : /^\(\)=>[A-Za-z_$][\w$]*\(\(\)=>import\("\.\/[^"\n]+"\)(?:\.then\([A-Za-z_$][\w$]*=>[A-Za-z_$][\w$]*\.[A-Za-z_$][\w$]*\))?,__vite__mapDeps\(\[[\d,]*\]\)\)(?=[,}])/.exec(value);
  if(!entry)throw Error('RETIRED_REGISTRY_CHANGED');
  let end=start+seam.length+entry[0].length;
  if(source[end]===',')end++;
  else if(source[start-1]===',')start--;
  source=source.slice(0,start)+source.slice(end);
 }
 return Buffer.from(source);
}
