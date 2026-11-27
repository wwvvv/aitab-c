import {readCookie,validCSRF} from '../../ddli-api/src/lib/contracts.mjs';
const fail=status=>Object.assign(Error('Admin request rejected'),{status});
async function body(request){
 if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))throw fail(415);
 const reader=request.body?.getReader();if(!reader)throw fail(400);
 const chunks=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>510000){await reader.cancel();throw fail(413);}chunks.push(value);}
 const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!data||typeof data!=='object'||Array.isArray(data))throw fail(400);return data;
 }catch(error){throw error.status?error:fail(400);}finally{reader.releaseLock();}
}
export function createAdminHandler({admin,origin,csrfSecret,cookieName='ddli_web_token',backups=null,notesV2=false,historyRestore=false}){
 if(new URL(origin).origin!==origin||typeof csrfSecret!=='string'||csrfSecret.length<32)throw Error('Invalid admin configuration');
 const reply=(status,data)=>Response.json(status===200?{code:200,data}:{code:status,msg:'管理请求被拒绝'},{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 return async request=>{
  const url=new URL(request.url),path=url.pathname;
  const backupFile=/^\/dtab\/admin\/backups\/([^/]+)\/([^/]+)$/.exec(path);
  const backupRoute=path==='/dtab/admin/backups'||backupFile;
  const member=/^\/dtab\/admin\/users\/([A-Za-z0-9_-]{1,120})\/(disabled|password)$/.exec(path);
  const user=/^\/dtab\/admin\/users\/([A-Za-z0-9_-]{1,120})$/.exec(path);
  const website=/^\/dtab\/admin\/websites\/([A-Za-z0-9-]{1,40})$/.exec(path);
  const wallpaper=/^\/dtab\/admin\/wallpapers\/([A-Za-z0-9-]{1,40})$/.exec(path);
  const app=/^\/dtab\/admin\/apps\/((?:web|widget)-[a-f0-9]{24})$/.exec(path);
  const methods=backupFile?['GET','DELETE']:backupRoute||path==='/dtab/admin/apps'||path==='/dtab/admin/capabilities'?['GET']:path==='/dtab/admin/users'||path==='/dtab/admin/websites'||path==='/dtab/admin/wallpapers'?['GET','POST']:path==='/dtab/admin/settings'?['GET','PUT']:user?['DELETE']:member?['PUT']:website||wallpaper||app?['PUT','DELETE']:[];
  if(!methods.length)return reply(404);if(!methods.includes(request.method))return reply(405);
  try{
   const token=readCookie(request.headers,cookieName);if(!token)throw fail(401);
   if(path==='/dtab/admin/capabilities'){await admin.authorize(token);return reply(200,{backups:{enabled:Boolean(backups),readOnly:backups?.readOnly!==false},notesV2:notesV2===true,historyRestore:historyRestore===true});}
   if(request.method!=='GET'&&(request.headers.get('origin')!==origin||request.headers.get('x-dtab-client')!=='newtab-v1'||!validCSRF(request.headers.get('x-dtab-csrf'),token,csrfSecret)))throw fail(403);
   if(backupRoute){
    await admin.authorize(token);
    if(!backups)throw fail(503);
    if(!backupFile)return reply(200,await backups.list());
    let source,name;try{source=decodeURIComponent(backupFile[1]);name=decodeURIComponent(backupFile[2]);}catch{throw fail(400);}
    if(request.method==='DELETE'){
     if(backups.readOnly!==false)throw fail(403);
     return reply(200,await backups.remove(source,name));
    }
    return await backups.download(source,name);
   }
   if(request.method==='GET')return reply(200,await (path.endsWith('/users')?admin.list(token):path.endsWith('/websites')?admin.websites(token,url.searchParams):path.endsWith('/apps')?admin.apps(token,url.searchParams):path.endsWith('/wallpapers')?admin.wallpapers(token,url.searchParams):admin.settings(token)));
   if(request.method==='DELETE'){
    if(user)return reply(200,await admin.deleteUser(token,user[1]));
    if(website)return reply(200,await admin.deleteWebsite(token,website[1]));
    if(wallpaper)return reply(200,await admin.deleteWallpaper(token,wallpaper[1]));
    if(app)return reply(200,await admin.deleteApp(token,app[1]));
   }
   const input=await body(request);
   if(app)return reply(200,await admin.saveApp(token,app[1],input));
   if(path==='/dtab/admin/wallpapers'||wallpaper)return reply(200,await admin.saveWallpaper(token,wallpaper?.[1]||null,input));
   if(path==='/dtab/admin/websites'||website)return reply(200,await admin.saveWebsite(token,website?.[1]||null,input));
   if(path==='/dtab/admin/users')return reply(200,await admin.create(token,input));
   if(path==='/dtab/admin/settings')return reply(200,await admin.saveSettings(token,input));
   const field=member[2]==='disabled'?'disabled':'password';
   if(Object.keys(input).length!==1||!Object.hasOwn(input,field))throw fail(400);
   return reply(200,await (field==='disabled'?admin.setDisabled(token,member[1],input.disabled):admin.resetPassword(token,member[1],input.password)));
  }catch(error){return reply([400,401,403,404,409,413,415].includes(error.status)?error.status:503);}
 };
}
