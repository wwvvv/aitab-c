import {createIdentityApi} from './identity-api.mjs';

class UploadAuthError extends Error {
 constructor(message,openLogin=false){super(message);this.status=401;this.openLogin=openLogin;}
}

async function uploadAsset(file,purpose){
 const api=createIdentityApi(),options={credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'X-Dtab-Client':'newtab-v1'}};
 const session=async()=>{
  try{
   const current=await api.session();
   if(!current.user?.userId||!current.csrfToken)throw Error('登录状态读取失败');
   return current;
  }catch(error){
   if(error?.status===401)throw new UploadAuthError('请先登录',true);
   throw Error('登录状态读取失败');
  }
 };
 const owner=await session(),body=new FormData();body.append('file',file);body.append('purpose',purpose);
 const response=await fetch('/dtab/assets',{...options,method:'POST',headers:{...options.headers,'X-Dtab-CSRF':owner.csrfToken},body});
 if(response.status===401)throw new UploadAuthError('登录状态已变化，请重试');
 const result=await response.json();if(!response.ok||result.code!==200)throw Error('上传失败');
 if((await session()).user.userId!==owner.user.userId)throw new UploadAuthError('登录状态已变化，请重试');
 return result.data;
}

// The original API takes one {path,file} argument and resolves to a URL string.
export async function ossUpload({path,file}){
 if(!(file instanceof Blob)||!['image/png','image/jpeg','image/webp','image/gif'].includes(file.type.toLowerCase()))throw Error('仅支持 PNG、JPEG、WebP 或 GIF 图片');
 const purpose=typeof path==='string'&&path.startsWith('itab/wallpaper/')?'wallpaper':typeof path==='string'&&/^(?:user-website-icon-v2|icons-submit)\//.test(path)?'icon':'component';
 try{
  const result=await uploadAsset(file,purpose);
  if(typeof result?.item?.url!=='string'||!/^https?:\/\//i.test(result.item.url))throw Error('invalid upload response');
  return result.item.url;
 }catch(error){
  if(error instanceof UploadAuthError){
   if(error.openLogin){
    let open;
    try{({default:open}=await import('/chunks/create_login-dQijezXJ.js'));open('login');}
    catch{throw error;}
   }
   throw error;
  }
  throw Error('图片上传失败，请稍后重试');
 }
}
