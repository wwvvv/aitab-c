export const wallpaperCategories=[
 ['全部','','border-all'],['自然','nature','leaf'],['动漫','acg','mickey'],
 ['艺术','art','image-generation'],['建筑','architecture','buildings'],
 ['生命','life','heart-handshake'],['纹理','geometry','photo-hexagon'],
 ['人物','people','user'],['其他','other','grip-horizontal'],
].map(([name,id,icon])=>({name,id,icon:`https://files.itab.link/itab/tabler-icons/${icon}.svg`}));
const ids=wallpaperCategories.map(c=>c.id),fail=()=>Object.assign(Error('Wallpaper request rejected'),{status:400});
export function parseWallpaperQuery(params=new URLSearchParams(),admin=false){
 const category=params.get('category')||'',q=(params.get('q')||'').trim(),status=params.get('status')||'all';
 const page=Number(params.get('page')||1),size=Number(params.get(admin?'pageSize':'size')||(admin?20:16));
 const sortKey=params.get('sortKey')||'updateTime',seed=params.get('_t')||'';
 if(!ids.includes(category)||q.length>120||!['all','published','unpublished'].includes(status)||!Number.isSafeInteger(page)||page<1||page>10000||!Number.isSafeInteger(size)||size<1||size>100||!['updateTime','useTotal','random'].includes(sortKey)||seed&&!/^\d{13}$/.test(seed))throw fail();
 return {category,q,status,page,size,sortKey,seed};
}
export function parseWallpaper(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['name','raw','thumb','categories','published'].includes(k)))throw fail();
 const text=(key,max)=>{const v=input[key]??'';if(typeof v!=='string'||v.length>max||/[\x00-\x1f\x7f]/.test(v))throw fail();return v.trim();};
 const url=(key,optional=false)=>{const v=text(key,2048);if(optional&&!v)return '';try{const u=new URL(v);if(!['http:','https:'].includes(u.protocol)||u.username||u.password||/\s/.test(v))throw Error();return v;}catch{throw fail();}};
 if(!Array.isArray(input.categories)||input.categories.length>8||new Set(input.categories).size!==input.categories.length||input.categories.some(c=>!c||!ids.includes(c))||typeof input.published!=='boolean')throw fail();
 return {name:text('name',160),raw:url('raw'),thumb:url('thumb',true),categories:[...input.categories],published:input.published};
}
