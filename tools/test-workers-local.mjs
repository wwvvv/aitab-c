import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {mkdir,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
const origin=process.env.AITAB_WORKERS_ORIGIN||'http://127.0.0.1:18187',checks=[];
assert.ok(['127.0.0.1','localhost'].includes(new URL(origin).hostname)&&new URL(origin).protocol==='http:','Local verification only');
const raw=async(path,{method='GET',data,session,headers={},expected=200}={})=>{
 const h={'X-Dtab-Client':'newtab-v1',...headers};if(session)h.Cookie=session.cookie;if(!['GET','HEAD'].includes(method)){h.Origin=origin;if(session)h['X-Dtab-CSRF']=session.csrf;}
 let body;if(data instanceof FormData)body=data;else if(data!==undefined){h['Content-Type']='application/json';body=JSON.stringify(data);}
 Object.assign(h,headers);
 const r=await fetch(origin+path,{method,headers:h,body,signal:AbortSignal.timeout(60000)});assert.equal(r.status,expected,path+' '+await(r.status!==expected?r.clone().text():Promise.resolve('')));return r;
};
const call=async(path,opts)=>{const r=await raw(path,opts),j=await r.json();return j.data;};
async function login(username,password){const r=await raw('/dtab/auth/login',{method:'POST',data:{username,password}}),data=(await r.json()).data;const cookie=r.headers.getSetCookie().find(c=>c.startsWith('ddli_web_token=')&&!c.includes('Max-Age=0')).split(';')[0];return {cookie,csrf:data.csrfToken};}
const mark=name=>{checks.push(name);console.log('PASS '+name);};
function png(){const crc=b=>{let c=0xffffffff;for(const x of b){c^=x;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return(c^0xffffffff)>>>0;};const chunk=(name,data)=>{const type=Buffer.from(name),n=Buffer.alloc(4),sum=Buffer.alloc(4);n.writeUInt32BE(data.length);sum.writeUInt32BE(crc(Buffer.concat([type,data])));return Buffer.concat([n,type,data,sum]);};const header=Buffer.alloc(13);header.writeUInt32BE(1);header.writeUInt32BE(1,4);header[8]=8;header[9]=6;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(Buffer.from([0,32,128,220,255]))),chunk('IEND',Buffer.alloc(0))]);}
const execute=sql=>{const result=spawnSync('docker',['exec','aitab-workers-local','node','/work/source/workers/node_modules/wrangler/bin/wrangler.js','d1','execute','DB','--local','--config','runtime/workers/wrangler.local.jsonc','--persist-to','runtime/workers/state','--command',sql,'--json'],{encoding:'utf8'});assert.equal(result.status,0,result.stderr);return JSON.parse(result.stdout)[0].results;};
const admin=await login('admin','admin123'),suffix=randomUUID().slice(0,8),password='Workers-test-'+suffix,users=[],books=[],assets=[];
let completed=false;
try{
 await raw('/dtab/admin/users',{expected:401});
 for(const username of ['qa_a_'+suffix,'qa_b_'+suffix]){const user=await call('/dtab/admin/users',{method:'POST',session:admin,data:{username,password}});users.push({...user,session:await login(username,password)});}
 const [a,b]=users;await raw('/dtab/admin/users',{session:a.session,expected:403});mark('cookie authentication and administrator isolation');
 const first=await call('/dtab/desktop',{session:a.session}),draft=structuredClone(first.desktop);draft.baseConfig.workerSmoke='one';
 const hasGallery=nodes=>Array.isArray(nodes)&&nodes.some(node=>node?.component==='gallery'||hasGallery(node?.children));
 assert.equal(hasGallery(first.desktop.navConfig),false);draft.navConfig[0].children.push({id:'infinite-gallery-smoke',component:'gallery'});
 await call('/dtab/desktop',{method:'PUT',session:a.session,data:{expectedRevision:first.revision,desktop:draft}});
 const current=await call('/dtab/desktop',{session:a.session});assert.equal(hasGallery(current.desktop.navConfig),true);
 const race=await Promise.all(['left','right'].map(async value=>{const d=structuredClone(current.desktop);d.baseConfig.workerSmoke=value;const r=await fetch(origin+'/dtab/desktop',{method:'PUT',headers:{Cookie:a.session.cookie,Origin:origin,'X-Dtab-Client':'newtab-v1','X-Dtab-CSRF':a.session.csrf,'Content-Type':'application/json'},body:JSON.stringify({expectedRevision:current.revision,desktop:d})});return r.status;}));assert.deepEqual(race.sort(),[200,409]);
 const other=await call('/dtab/desktop',{session:b.session});assert.equal(other.desktop.baseConfig.workerSmoke,undefined);
 await raw('/dtab/desktop',{method:'PUT',session:a.session,headers:{'X-Dtab-CSRF':'invalid'},data:{expectedRevision:current.revision,desktop:draft},expected:403});mark('desktop atomic revision conflict, CSRF and account isolation');
 const apps=await call('/dtab/apps',{session:a.session});await call('/dtab/apps',{method:'PUT',session:a.session,data:{expectedRevision:apps.revision,apps:apps.apps}});
 const note={deviceId:'worker-smoke',notes:[{action:'add',id:'note-'+suffix,title:'Chunked note',content:'测'.repeat(680000),fixed:false,ct:1,clientSeq:1,version:0}]};
 const pushed=await call('/dtab/notes/push',{method:'POST',session:a.session,data:note});const replay=await call('/dtab/notes/push',{method:'POST',session:a.session,data:note});assert.deepEqual(replay,pushed);
 const synced=await call('/dtab/notes/sync',{method:'POST',session:a.session,data:{since:0}});assert.ok(JSON.stringify(synced).includes('测'.repeat(1000)));
 const foreignNotes=await call('/dtab/notes/sync',{method:'POST',session:b.session,data:{since:0}});assert.ok(!JSON.stringify(foreignNotes).includes('Chunked note'));
 await raw('/dtab/notes/push',{method:'POST',session:a.session,data:{...note,notes:[{...note.notes[0],content:'changed receipt'}]},expected:409});mark('D1 >2MB notes chunking, receipt replay and isolation');
 const requestId=randomUUID(),point=await call('/dtab/history/create',{method:'POST',session:a.session,data:{requestId,label:'Worker smoke'}});assert.equal((await call('/dtab/history/create',{method:'POST',session:a.session,data:{requestId,label:'Worker smoke'}})).snapshotId,point.snapshotId);
 await raw('/dtab/history/preview',{method:'POST',session:b.session,data:{snapshotId:point.snapshotId},expected:404});
 const preview=await call('/dtab/history/preview',{method:'POST',session:a.session,data:{snapshotId:point.snapshotId}});const restore={requestId:randomUUID(),snapshotId:point.snapshotId,scopes:['desktop','notes','todos'],expected:preview.expected};const restored=await call('/dtab/history/restore',{method:'POST',session:a.session,data:restore});assert.deepEqual(await call('/dtab/history/restore',{method:'POST',session:a.session,data:restore}),restored);mark('chunked history snapshot restore and idempotent receipts');
 const catalog=await call('/dtab/app-center/catalog');assert.ok(catalog.widgets.length>0);assert.equal(catalog.catalog.length,0);assert.ok(catalog.widgets.some(widget=>widget.component==='gallery'&&widget.requiresLogin));await raw('/dtab/photos',{expected:404});await raw('/dtab/photos',{session:a.session,expected:404});mark('infinite album is available; retired photo routes stay absent');
 const websites=await raw('/website/list'),wallpapers=await raw('/wallpaper/list');assert.ok((await websites.json()).data.length>0);assert.ok((await wallpapers.json()).data.length>0);mark('native catalog and original public website/wallpaper libraries');
 const form=new FormData();form.append('file',new Blob([png()],{type:'image/png'}),'worker-smoke.png');form.append('purpose','component');const uploaded=(await call('/dtab/assets',{method:'POST',session:a.session,data:form})).item;assets.push({id:uploaded.id,session:a.session});
 await raw(uploaded.url.slice(origin.length),{expected:401});assert.equal((await raw(uploaded.url.slice(origin.length),{session:a.session})).headers.get('content-type'),'image/png');const thumb=await raw(uploaded.thumbUrl.slice(origin.length),{session:a.session});assert.equal(thumb.headers.get('content-type'),'image/webp');assert.ok((await thumb.arrayBuffer()).byteLength>0);
 await raw('/dtab/assets/'+uploaded.id,{method:'DELETE',session:b.session,expected:404});
 let desktop=await call('/dtab/desktop',{session:a.session});desktop.desktop.baseConfig.workerSmokeAsset=uploaded.url;await call('/dtab/desktop',{method:'PUT',session:a.session,data:{expectedRevision:desktop.revision,desktop:desktop.desktop}});
 await raw('/dtab/assets/'+uploaded.id,{method:'DELETE',session:a.session,expected:409});desktop=await call('/dtab/desktop',{session:a.session});delete desktop.desktop.baseConfig.workerSmokeAsset;await call('/dtab/desktop',{method:'PUT',session:a.session,data:{expectedRevision:desktop.revision,desktop:desktop.desktop}});
 await call('/dtab/assets/'+uploaded.id,{method:'DELETE',session:a.session});await raw(uploaded.url.slice(origin.length),{session:a.session,expected:404});assets.pop();mark('private images, WASM thumbnail, reference protection and logical removal');
 for(const purpose of ['wallpaper','icon']){
  const image=new FormData();image.append('file',new Blob([png()],{type:'image/png'}),'worker-'+purpose+'.png');image.append('purpose',purpose);
  const item=(await call('/dtab/assets',{method:'POST',session:a.session,data:image})).item;assets.push({id:item.id,session:a.session});
  const path=item.url.slice(origin.length),content=await raw(path,{session:a.session});assert.deepEqual(Buffer.from(await content.arrayBuffer()),png());assert.equal(content.headers.get('cache-control'),'private,no-store');await raw(path,{session:b.session,expected:404});
  await call('/dtab/assets/'+item.id,{method:'DELETE',session:a.session});assets.pop();
 }
 mark('R2 wallpaper and icon bytes, private caching and account isolation');
 const bookText='AiTab test book '+suffix+'\nChapter one\nAccount-private text.';
 const bookForm=()=>{const file=new FormData();file.append('file',new Blob([bookText],{type:'text/plain'}),'worker-smoke.txt');return file;};
 const book=(await call('/dtab/reader/books',{method:'POST',session:a.session,data:bookForm()})).book;books.push({id:book.id,session:a.session});
 const second=(await call('/dtab/reader/books',{method:'POST',session:b.session,data:bookForm()})).book;books.push({id:second.id,session:b.session});
 const duplicate=await call('/dtab/reader/books',{method:'POST',session:a.session,data:bookForm()});assert.equal(duplicate.duplicate,true);assert.equal(duplicate.book.id,book.id);
 assert.ok([book.id,second.id].every(id=>/^[a-f0-9-]{36}$/.test(id)));
 const physical=execute("SELECT o.provider,json_extract(o.manifest,'$.key') AS object_key FROM stored_objects o JOIN reader_books b ON b.object_key=o.storage_key WHERE b.id IN ('"+book.id+"','"+second.id+"')");
 assert.equal(physical.length,2);assert.ok(physical.every(row=>row.provider==='r2'&&/^books\/cas\/[a-f0-9]{64}$/.test(row.object_key)));assert.equal(physical[0].object_key,physical[1].object_key);
 const filePath='/dtab/reader/books/'+book.id+'/file';await raw(filePath,{expected:401});await raw(filePath,{session:b.session,expected:404});assert.equal(await(await raw(filePath,{session:a.session})).text(),bookText);
 await call('/dtab/reader/books/'+book.id+'/lightread',{method:'PUT',session:a.session,data:{location:'chapter-1',progress:0.4,tags:['test']}});const shelf=await call('/dtab/reader/books',{session:a.session});assert.equal(shelf.books[0].progress.lightread.progress,0.4);
 const otherShelf=await call('/dtab/reader/books',{session:b.session});assert.equal(otherShelf.books[0].progress.lightread,undefined);
 await raw('/dtab/admin/users/'+a.id,{method:'DELETE',session:admin,expected:409});await call('/dtab/reader/books/'+book.id,{method:'DELETE',session:a.session});books.splice(0,1);
 assert.equal(await(await raw('/dtab/reader/books/'+second.id+'/file',{session:b.session})).text(),bookText);
 await call('/dtab/reader/books/'+second.id,{method:'DELETE',session:b.session});books.pop();mark('R2 book CAS reuse, independent progress and shared-file deletion safety');
 const settings=await call('/dtab/admin/assets/settings',{session:admin});assert.equal(settings.provider,'r2');await raw('/dtab/admin/assets/settings',{method:'PUT',session:admin,data:{expectedRevision:settings.revision-1,enabled:settings.enabled,maxFileBytes:settings.maxFileBytes},expected:409});
 const adminApps=await call('/dtab/admin/apps?pageSize=100',{session:admin});assert.equal(adminApps.summary.web,0);assert.equal(adminApps.summary.total,adminApps.items.length);assert.ok(adminApps.items.every(item=>item.kind==='native'));
 const readerApp=adminApps.items.find(item=>item.component==='reader'),wallpaperApp=adminApps.items.find(item=>item.component==='wallpaper'),clockApp=adminApps.items.find(item=>item.component==='clock');assert.ok(readerApp&&wallpaperApp&&clockApp);
 const appPayload=row=>({name:row.name,description:row.description,icon:row.icon,nativeCategories:row.nativeCategories,featured:row.featured,published:row.published,sortOrder:row.sortOrder});
 const readerPolicy={...appPayload(readerApp),bookSlots:readerApp.bookSlots,maxBookBytes:readerApp.maxBookBytes,expectedSettingsRevision:readerApp.settingsRevision};
 await call('/dtab/admin/apps/'+readerApp.key,{method:'PUT',session:admin,data:readerPolicy});
 await raw('/dtab/admin/apps/'+readerApp.key,{method:'PUT',session:admin,data:readerPolicy,expected:409});
 await raw('/dtab/admin/apps/'+clockApp.key,{method:'PUT',session:admin,data:{...appPayload(clockApp),bookSlots:1,expectedSettingsRevision:readerApp.settingsRevision},expected:400});
 const updatedApps=await call('/dtab/admin/apps?pageSize=100',{session:admin}),currentWallpaper=updatedApps.items.find(item=>item.component==='wallpaper');
 await call('/dtab/admin/apps/'+currentWallpaper.key,{method:'PUT',session:admin,data:{...appPayload(currentWallpaper),wallpaperSlots:currentWallpaper.wallpaperSlots,expectedSettingsRevision:currentWallpaper.settingsRevision}});
 for(const row of updatedApps.items){assert.match(row.icon,/^\/ddli\.cn\/app-icons\/[A-Za-z]+\.(svg|jpg|png|webp)$/);const image=await raw(row.icon);assert.ok(image.headers.get('content-type').startsWith('image/'));assert.ok((await image.arrayBuffer()).byteLength>0);}
 const usage=await call('/dtab/storage',{session:a.session});assert.equal(usage.assets.files,0);assert.ok(usage.notes.bytes>2000000);assert.equal(usage.reader.maxBooks,readerApp.bookSlots);assert.equal(usage.reader.maxFileBytes,readerApp.maxBookBytes);assert.equal(usage.assets.maxWallpapers,currentWallpaper.wallpaperSlots);mark('clean application catalog, app capability isolation, policy CAS and local icon delivery');
 const extension=await call('/dtab/admin/app-storage/gallery',{session:admin});assert.equal(extension.token,undefined);assert.equal(typeof extension.tokenConfigured,'boolean');await raw('/dtab/admin/app-storage/gallery',{session:a.session,expected:403});
 const aiStorage=await call('/dtab/admin/app-storage/ai-image',{session:admin});assert.equal(aiStorage.token,undefined);mark('independent extension settings and administrator-only credential visibility');
 const tools=await call('/dtab/components/status',{session:a.session});assert.deepEqual(tools.operations,[]);await raw('/dtab/components/uploadFile',{method:'POST',session:a.session,data:{},expected:410});mark('PDF and OCR explicitly disabled');
 await call('/dtab/auth/logout',{method:'POST',session:b.session,data:{}});await raw('/dtab/desktop',{session:b.session,expected:401});mark('logout revokes the current session');
 completed=true;
}finally{
 for(const item of books)await call('/dtab/reader/books/'+item.id,{method:'DELETE',session:item.session}).catch(()=>{});
 for(const item of assets)await call('/dtab/assets/'+item.id,{method:'DELETE',session:item.session}).catch(()=>{});
 if(users.length){
  const ids=users.map(user=>user.id);assert.ok(ids.every(id=>/^[a-f0-9-]{36}$/.test(id)));const list=ids.map(id=>"'"+id+"'").join(',');
  const rows=execute('SELECT id,owner_id,owner_name,provider,manifest FROM stored_objects WHERE owner_id IN('+list+')'),keys=new Set();
  for(const row of rows){
   assert.match(row.owner_name,/^qa_[ab]_/);assert.equal(row.provider,'r2');
   const key=JSON.parse(row.manifest).key||'system/'+row.owner_id+'/'+row.id;assert.match(key,/^(?:system\/[a-f0-9-]{36}\/[a-f0-9-]{36}|books\/cas\/[a-f0-9]{64})$/);
   const foreign=execute("SELECT count(*) AS count FROM stored_objects WHERE provider='r2' AND json_extract(manifest,'$.key')='"+key+"' AND (owner_id IS NULL OR owner_id NOT IN("+list+"))")[0].count;
   if(!foreign)keys.add(key);
  }
  for(const key of keys){const result=spawnSync('docker',['exec','aitab-workers-local','node','/work/source/workers/node_modules/wrangler/bin/wrangler.js','r2','object','delete','ddli-private/'+key,'--local','--config','runtime/workers/wrangler.local.jsonc','--persist-to','runtime/workers/state'],{encoding:'utf8'});assert.equal(result.status,0,result.stderr);}
  execute('DELETE FROM stored_objects WHERE owner_id IN('+list+');');
 }
 for(const user of users)await call('/dtab/admin/users/'+user.id,{method:'DELETE',session:admin}).catch(()=>{});
 await call('/dtab/auth/logout',{method:'POST',session:admin,data:{}}).catch(()=>{});
 await mkdir(new URL('../artifacts/workers-verification/',import.meta.url),{recursive:true});await writeFile(new URL('../artifacts/workers-verification/http.json',import.meta.url),JSON.stringify({origin,checks,completed},null,2));
}
console.log(JSON.stringify({passed:true,checks:checks.length,origin}));
