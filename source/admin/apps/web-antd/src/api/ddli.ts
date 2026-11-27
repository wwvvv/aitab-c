let csrf='';
export function clearSessionCache(){csrf='';}
export async function ddli<T=any>(path:string,method='GET',data?:unknown):Promise<T>{
 const headers:Record<string,string>={'X-Dtab-Client':'newtab-v1'};
 if(data!==undefined)headers['Content-Type']='application/json';
 if((method!=='GET'&&path!=='/dtab/auth/login')||path.startsWith('/dtab/admin/feedback')){
  if(!csrf)await session();headers['X-Dtab-CSRF']=csrf;
 }
 const response=await fetch(path,{method,headers,credentials:'same-origin',cache:'no-store',redirect:'error',...(data===undefined?{}:{body:JSON.stringify(data)})});
 const body=await response.json();
 if(!response.ok||body.code!==200){if(response.status===401)csrf='';throw Object.assign(new Error(response.status===403?'没有管理权限或请求校验失败':body.msg||(response.status===409?'内容已变化，请刷新后重试':'请求失败')),{status:response.status});}
 return body.data;
}
export async function session(){const value=await ddli('/dtab/auth/session');csrf=value.csrfToken;return value;}
export async function adminSession(){const value=await session();await ddli('/dtab/admin/users');return value;}
