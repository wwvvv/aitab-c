export async function registrationStatus(fetchImpl=fetch){
 try{const response=await fetchImpl('/dtab/auth/registration',{credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'X-Dtab-Client':'newtab-v1'}});const body=await response.json();return response.ok&&body.code===200&&body.data?.registrationOpen===true;}catch{return false;}
}
