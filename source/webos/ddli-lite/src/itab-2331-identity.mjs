import {createHash} from 'node:crypto';
export const identityModulePath='/chunks/getClientId-50cT9c4u.js';
export function adaptItabIdentityModule(bytes){
 if(createHash('sha256').update(bytes).digest('hex')!=='276151553d78cc954f864a5313131adcb5f4b3782d29343cf8b72684aec0d129')throw Error('ITAB_IDENTITY_MODULE_CHANGED');
 const source=bytes.toString();const start=source.indexOf('s=()=>(o.remove("token")');const end=source.indexOf(';const l=async',start);
 if(start<0||end<start)throw Error('ITAB_LOGOUT_SEAM_CHANGED');
 return Buffer.from(source.slice(0,start)+'s=async()=>{try{const {logoutWithPendingSaves}=await import("/ddli.cn/history-ui.mjs");await logoutWithPendingSaves();r.value={};location.reload()}catch(error){console.error("DDLI logout failed");alert(error?.code==="DDLI_LOGOUT_SAVE_PENDING"?error.message:"退出未完成，请重试。")}}'+source.slice(end));
}
