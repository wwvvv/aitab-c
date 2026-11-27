import {createHash} from 'node:crypto';
export const unionModulePath='/chunks/unionConfig-BADPONVG.js';
export function adaptItabUnionModule(bytes){
 if(createHash('sha256').update(bytes).digest('hex')!=='d16dfab6549c0b48d7a4ca117d10aa50c23180f660153041ba4808bd7bfe0dce')throw Error('ITAB_UNION_MODULE_CHANGED');
 const source=bytes.toString(),start=source.indexOf('const o=async()=>{'),end=source.indexOf(';export{o as default};',start);
 if(start<0||end<start)throw Error('ITAB_UNION_SEAM_CHANGED');
 // The identity-owned desktop mapping wins over the extension's shared expiring cache.
 return Buffer.from(source.slice(0,start)+`const o=async()=>{
 const raw=localStorage.getItem('unionConfig');
 if(raw!==null){const value=JSON.parse(raw);if(!Array.isArray(value))throw Error('桌面链接映射格式异常');return value;}
 const response=await i();if(!Array.isArray(response.data))throw Error('默认链接映射读取失败');return response.data;
 }`+source.slice(end));
}
