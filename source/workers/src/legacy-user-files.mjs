import {createHash} from 'node:crypto';
import {fail} from './security.mjs';

const encoder=new TextEncoder();
const safePath=path=>typeof path==='string'&&path.startsWith('/file/')&&path.length<=2048&&!/[\\?#\x00-\x20]/.test(path)&&path.split('/').every((s,i)=>i===0||s&&s!=='.'&&s!=='..');

// Used only by the explicit migration. Normal system requests never call ImgBed.
export function createLegacyUserFileReader(env){
 let configuration;
 function config(){
  if(configuration)return configuration;
  let origin;try{origin=new URL(env.USER_FILES_ORIGIN);}catch{throw fail(503,'旧文件服务尚未配置');}
  const local=/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(env.APP_ORIGIN||'');
  if(origin.origin!==env.USER_FILES_ORIGIN||origin.username||origin.password||!(origin.protocol==='https:'||local&&origin.protocol==='http:'&&['imgbed','127.0.0.1','localhost'].includes(origin.hostname)))throw fail(503,'旧文件服务配置无效');
  const master=Buffer.from(env.USER_FILES_KEY||'','base64url'),token=env.USER_FILES_TOKEN;
  if(master.length!==32||typeof token!=='string'||!token.length||/[\x00-\x20]/.test(token))throw fail(503,'旧文件服务配置无效');
  configuration={origin:origin.origin,token,master,keyId:createHash('sha256').update(master).digest('hex').slice(0,16)};return configuration;
 }
 return {async read(row){
  const manifest=JSON.parse(row.manifest),c=config();
  if(row.provider!=='imgbed'||manifest.version!==1||manifest.keyId!==c.keyId||!Array.isArray(manifest.parts))throw fail(503,'旧文件密钥不可用');
  const material=await crypto.subtle.importKey('raw',c.master,'HKDF',false,['deriveKey']);
  const key=await crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:encoder.encode(row.id),info:encoder.encode('aitab-user-file-v1')},material,{name:'AES-GCM',length:256},false,['decrypt']);
  const parts=[];let size=0;
  for(const [index,part] of manifest.parts.entries()){
   if(!safePath(part.path)||!Number.isSafeInteger(part.size)||part.size<0||part.size>4*1024*1024)throw fail(502,'旧文件清单无效');
   let response;try{response=await fetch(c.origin+part.path,{headers:{Authorization:'Bearer '+c.token},redirect:'manual',signal:AbortSignal.timeout(120000)});}catch{throw fail(502,'旧文件服务暂时不可用');}
   if(!response.ok){await response.body?.cancel();throw fail(502,'旧文件读取失败');}
   const bytes=new Uint8Array(await response.arrayBuffer());if(bytes.byteLength!==part.size+28)throw fail(502,'旧文件完整性检查失败');
   let plain;try{plain=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(0,12),additionalData:encoder.encode(JSON.stringify(['aitab-user-file-v1',row.id,manifest.aadKey,index]))},key,bytes.subarray(12)));}catch{throw fail(502,'旧文件完整性检查失败');}
   parts.push(plain);size+=plain.byteLength;if(size>32*1024*1024)throw fail(413,'旧系统文件过大');
  }
  const bytes=Buffer.concat(parts);
  if(bytes.byteLength!==row.size||createHash('sha256').update(bytes).digest('hex')!==manifest.sha256)throw fail(502,'旧文件完整性检查失败');
  return bytes;
 }};
}
