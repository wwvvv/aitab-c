import {mkdir,writeFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
await mkdir('runtime/imgbed/data',{recursive:true});
const envPath='runtime/imgbed/service.env';
try{await writeFile(envPath,'BASIC_USER=admin\nBASIC_PASS=admin123\nAUTH_CODE='+randomBytes(32).toString('hex')+'\nAI_CONFIG_SECRET='+randomBytes(32).toString('hex')+'\nEXPIRY_CLEANUP_INTERVAL_MINUTES=0\n',{flag:'wx',mode:0o600});}catch(e){if(e.code!=='EEXIST')throw e;}
if(process.argv.includes('--connect')){
 const app=process.argv.find(value=>value.startsWith('--app='))?.slice(6)||'gallery';
 if(!['gallery','ai-image'].includes(app))throw Error('Invalid application');
 const origin=process.env.AITAB_WORKERS_ORIGIN||'http://127.0.0.1:18187';
 if(!/^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(origin))throw Error('Local verification only');
 let mainCookie='',csrf='';
 try{
  const mainLogin=await fetch(origin+'/dtab/auth/login',{method:'POST',headers:{Origin:origin,'X-Dtab-Client':'newtab-v1','Content-Type':'application/json'},body:JSON.stringify({username:'admin',password:'admin123'}),redirect:'error'});
  if(!mainLogin.ok)throw Error('AiTab administrator login failed');
  mainCookie=mainLogin.headers.getSetCookie().find(value=>value.startsWith('ddli_web_token=')&&!value.includes('Max-Age=0'))?.split(';')[0];
  csrf=(await mainLogin.json()).data?.csrfToken;if(!mainCookie||!csrf)throw Error('AiTab administrator session invalid');
  const headers={Cookie:mainCookie,'X-Dtab-Client':'newtab-v1'},path='/dtab/admin/app-storage/'+app;
  const current=await fetch(origin+path,{headers,redirect:'error'});if(!current.ok)throw Error('Application settings unavailable');
  const config=(await current.json()).data;
  if(config.tokenConfigured)throw Error('Application credential already configured; use the administrator form to replace it');
 const login=await fetch('http://127.0.0.1:18189/api/auth/adminLogin',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin',password:'admin123'}),redirect:'error'});
 if(!login.ok)throw Error('ImgBed administrator session failed: HTTP '+login.status);
 const cookie=login.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ');
 const response=await fetch('http://127.0.0.1:18189/api/manage/apiTokens',{method:'POST',headers:{Cookie:cookie,'Content-Type':'application/json'},body:JSON.stringify({name:'AiTab '+app,owner:'admin',permissions:['upload','list','delete']}),redirect:'error'});
 if(!response.ok)throw Error('ImgBed token creation failed: HTTP '+response.status);
 const result=await response.json();if(typeof result.token!=='string'||!/^imgbed_[A-Za-z0-9_-]+$/.test(result.token))throw Error('ImgBed token response invalid');
  const saved=await fetch(origin+path,{method:'PUT',headers:{...headers,Origin:origin,'X-Dtab-CSRF':csrf,'Content-Type':'application/json'},body:JSON.stringify({expectedRevision:config.revision,enabled:false,origin:'http://imgbed:8080',channel:'cfr2',channelName:'',token:result.token}),redirect:'error'});
  if(!saved.ok)throw Error('Application configuration failed: HTTP '+saved.status);
 }finally{
  if(mainCookie&&csrf){const loggedOut=await fetch(origin+'/dtab/auth/logout',{method:'POST',headers:{Cookie:mainCookie,Origin:origin,'X-Dtab-Client':'newtab-v1','X-Dtab-CSRF':csrf},redirect:'error'});if(!loggedOut.ok)throw Error('AiTab administrator logout failed');}
 }
 console.log(JSON.stringify({configured:true,app,enabled:false,localFilesystemOnly:true}));
}else console.log('Private ImgBed runtime prepared; existing configuration preserved.');
