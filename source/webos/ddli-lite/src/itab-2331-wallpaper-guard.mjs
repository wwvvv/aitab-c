import {createHash} from 'node:crypto';
export const wallpaperGuardModulePath='/chunks/main-Cgoff0cd.js';
// The default wallpaper address below is mirrored and rewritten like any other mirrored address.
const fallback='https://files.itab.link/wallpaper/wallspic/166228.jpg?x-oss-process=image/resize,limit_1,w_2560,h_1440/quality,Q_94/format,webp';
const before='function Qe(e,t){if(0==t.type||1==t.type||4==t.type)e.style=`background-image:url(${t.src})`,e.firstChild&&e.removeChild(e.firstChild);';
// An external image that cannot be loaded would leave an empty background. Probe the same
// address once; if it fails and the wallpaper has not been changed since, show the default.
const after=`const ddliWallpaperFallback="${fallback}";function ddliLocalWallpaper(u){if("string"==typeof u&&u.indexOf("https://files.itab.link/itab/defaultWallpaper/defaultWallpaper.webp")===0)u=ddliWallpaperFallback;return typeof u=="string"&&u.indexOf("https://files.itab.link/")===0?"/aitab-assets/live/"+u.slice(24):u}function ddliWallpaperGuard(e,t){const s=t.src;if("string"!=typeof s||!(/^https?:\\/\\//.test(s)||"/"===s[0])||s===ddliWallpaperFallback||e.aitabWallOrigin===ddliWallpaperFallback)return;const k=e.aitabWall,p=new window.Image;p.onerror=()=>{e.aitabWall===k&&(e.style.backgroundImage=\`url(\${ddliWallpaperFallback})\`)},p.src=s}function Qe(e,t){if(t&&typeof t.src=="string"){const o=t.src;t={...t,src:ddliLocalWallpaper(o)};e.aitabWallOrigin=o;e.aitabWall=t.type+"|"+o}else e.aitabWall=t.type+"|"+t.src;if(0==t.type||1==t.type||4==t.type)e.style=\`background-image:url(\${t.src})\`,ddliWallpaperGuard(e,t),e.firstChild&&e.removeChild(e.firstChild);`;
export function adaptItabWallpaperGuard(bytes){
 if(createHash('sha256').update(bytes).digest('hex')!=='b9fb7551937f9161c2d27b469b5a8bc2ae7ff00b4f6e6b4fb4d0006c88815a40')throw Error('ITAB_WALLPAPER_GUARD_CHANGED');
 const source=bytes.toString();
 if(source.split(before).length!==2)throw Error('ITAB_WALLPAPER_GUARD_SEAM_CHANGED');
 return Buffer.from(source.replace(before,()=>after));
}
