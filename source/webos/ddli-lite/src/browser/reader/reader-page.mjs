// Reading engine only: the original Vue/Element UI owns layout, controls and theme.
import {createReaderApi} from './reader-api.mjs';
import {decodeReaderText,readerTextChapters} from './reader-text.mjs';
let libraries;
function loadLibraries(){return libraries??=(async()=>{for(const [name,global]of [['jszip.min.js','JSZip'],['epub.min.js','ePub']]){if(globalThis[global])continue;await new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='/ddli.cn/apps/reader/vendor/'+name;script.onload=resolve;script.onerror=()=>reject(Error('阅读内核加载失败，请刷新重试'));document.head.append(script);});}})().catch(error=>{libraries=undefined;throw error;});}
const percent=value=>Math.max(0,Math.min(1,Number(value)||0));
const readerMessages=new Set(['阅读内核加载失败，请刷新重试','文件不是有效的 EPUB，或文件已损坏','EPUB 缺少书籍目录文件','EPUB 解压后内容过大','仅支持 EPUB 和 TXT','单本书籍需在 1 字节至 15 MiB 之间','TXT 内容为空或不是有效文本','浏览器不允许本机存储，请检查隐私设置。','本机书架无法打开，请检查浏览器存储权限。','浏览器存储空间不足，请移除不需要的书籍。','本机书架保存失败，请重试。','本机书架最多 50 本、150 MiB，请先移除不需要的书籍。','本机书籍不存在。']);
export function readerModel(){return {books:[],active:null,chapters:[],chapterIndex:0,progress:{location:'',percentage:0,chapter:'',fontSize:18,theme:'light'},loading:false,ready:false,guest:true,blocked:false,status:'正在读取书架…',error:''};}
export function createReaderController({model:m,surface,nextTick}){
 const api=createReaderApi();let book,rendition,article,text='',textChapters=[],generation=0,disposed=false,restoring=false,pending,saveTimer,saveTail=Promise.resolve();
 const notify=()=>window.dispatchEvent(new Event('ddli-reader-updated'));
 const message=(text,error='')=>{if(!disposed){m.status=text;m.error=error;}};
 const identityError=(error,fallback='阅读操作未完成，请重试')=>{if(error?.code==='READER_IDENTITY_CHANGED'){pending=null;clearTimeout(saveTimer);generation++;disposeBook();m.active=null;m.books=[];m.blocked=true;message('账号已变化，请关闭后重新打开阅读组件。','账号已变化，请关闭后重新打开阅读组件。');}else{const text=readerMessages.has(error?.message)?error.message:fallback;message(text,text);}};
 async function loadShelf(){m.books=(await api.list()).books;m.guest=api.isGuest;}
 function disposeBook(){try{rendition?.destroy();}catch{}rendition=null;try{book?.destroy();}catch{}book=null;article=null;surface()?.replaceChildren();}
 function applyTheme(){
  const target=surface();if(!target)return;const cs=getComputedStyle(target),dark=document.documentElement.classList.contains('dark');
  m.progress.theme=dark?'dark':'light';
  if(article){article.style.fontSize=m.progress.fontSize+'px';article.style.color='inherit';}
  if(rendition){rendition.themes.default({body:{color:cs.color+' !important',background:cs.getPropertyValue('--d-bg-panel')+' !important','line-height':'1.8'}});rendition.themes.fontSize(m.progress.fontSize+'px');}
 }
 const observer=new MutationObserver(()=>applyTheme());observer.observe(document.documentElement,{attributes:true,attributeFilter:['class','style']});
 function scheduleSave(){if(disposed||!m.active||restoring||m.blocked)return;pending={id:m.active.id,progress:{...m.progress}};clearTimeout(saveTimer);saveTimer=setTimeout(()=>{flush().catch(identityError);},500);}
 async function flush(keepalive=false){
  clearTimeout(saveTimer);const change=pending;pending=null;if(!change)return saveTail;
  saveTail=saveTail.catch(()=>{}).then(async()=>{try{const result=await api.progress(change.id,change.progress,keepalive);const i=m.books.findIndex(x=>x.id===change.id);if(i>=0)m.books[i]=result.book;message(api.isGuest?'进度已保存在本机':'进度已保存到账号');notify();}catch(error){if(error.code!=='READER_IDENTITY_CHANGED'&&!pending)pending=change;if(error?.code==='READER_IDENTITY_CHANGED')identityError(error);else{const detail=readerMessages.has(error?.message)?error.message:'请检查网络或浏览器存储后重试。';message('阅读进度未保存。'+detail,'阅读进度未保存。'+detail);}}});return saveTail;
 }
 function sanitize(doc){
  doc.querySelectorAll('script,iframe,object,embed,form,meta[http-equiv]').forEach(e=>e.remove());
  for(const node of doc.querySelectorAll('*'))for(const attribute of [...node.attributes])if(/^on/i.test(attribute.name)||(['href','src','xlink:href'].includes(attribute.name)&&/^\s*javascript:/i.test(attribute.value)))node.removeAttribute(attribute.name);
  const csp=doc.createElement('meta');csp.setAttribute('http-equiv','Content-Security-Policy');csp.setAttribute('content',"default-src 'none'; img-src blob: data:; style-src 'unsafe-inline' blob:; font-src blob: data:;");doc.head?.prepend(csp);
 }
 async function validateEpub(bytes){await loadLibraries();let zip;try{zip=await globalThis.JSZip.loadAsync(bytes);}catch{throw Error('文件不是有效的 EPUB，或文件已损坏');}const files=Object.values(zip.files);if(!zip.file('META-INF/container.xml'))throw Error('EPUB 缺少书籍目录文件');if(files.length>5000||files.reduce((s,f)=>s+(f._data?.uncompressedSize||0),0)>100*1024*1024)throw Error('EPUB 解压后内容过大');}
 const flatten=(items,depth=0)=>items.flatMap(x=>[{href:x.href,label:('- '.repeat(depth)+x.label).trim()},...flatten(x.subitems||[],depth+1)]);
 function showText(index,offset){
  const n=Math.max(0,Math.min(textChapters.length-1,index)),c=textChapters[n];if(!c||!article)return;
  restoring=true;m.chapterIndex=n;article.textContent=text.slice(c.start,c.end);m.progress.chapter=c.label;m.progress.location=String(offset??c.start);m.progress.percentage=percent(Number(m.progress.location)/Math.max(1,text.length-1));
  requestAnimationFrame(()=>{if(disposed||!article)return;const ratio=percent((Number(m.progress.location)-c.start)/Math.max(1,c.end-c.start));surface().scrollTop=ratio*Math.max(0,surface().scrollHeight-surface().clientHeight);restoring=false;scheduleSave();});
 }
 async function open(item){
  if(m.loading||m.blocked)return;await flush();if(m.blocked)return;const epoch=++generation;disposeBook();m.loading=true;m.active=item;m.progress=Object.fromEntries(Object.entries({location:'',percentage:0,chapter:'',fontSize:18,theme:'light'}).map(([key,value])=>[key,item.progress?.[key]??value]));m.chapters=[];restoring=true;message('正在打开书籍…');
  try{
   await nextTick();const bytes=await api.file(item.id);if(disposed||epoch!==generation)return;
   if(item.format==='epub'){
    await validateEpub(bytes);if(disposed||epoch!==generation)return;const opened=globalThis.ePub(undefined,{replacements:'blobUrl'});book=opened;opened.spine.hooks.content.register(sanitize);await opened.open(bytes,'binary');await opened.ready;if(disposed||epoch!==generation)return;
    m.chapters=flatten((await opened.loaded.navigation).toc);await opened.locations.generate(1200);if(disposed||epoch!==generation)return;
    rendition=opened.renderTo(surface(),{width:'100%',height:'100%',flow:'paginated',spread:'none',allowScriptedContent:false,allowPopups:false});applyTheme();
    rendition.on('relocated',location=>{if(disposed||epoch!==generation||!location?.start)return;const s=location.start;m.progress.location=s.cfi;m.progress.percentage=percent(opened.locations.percentageFromCfi(s.cfi));const i=m.chapters.findIndex(x=>x.href.split('#')[0]===s.href?.split('#')[0]);if(i>=0){m.chapterIndex=i;m.progress.chapter=m.chapters[i].label;}scheduleSave();});
    rendition.hooks.content.register(contents=>contents.document.addEventListener('keydown',onKey));
    try{await rendition.display(m.progress.location||undefined);}catch(error){if(!m.progress.location)throw error;await rendition.display();}
    if(disposed||epoch!==generation)return;restoring=false;scheduleSave();
   }else{
    text=decodeReaderText(new Uint8Array(bytes)).text;textChapters=readerTextChapters(text);m.chapters=textChapters;
    article=document.createElement('article');article.id='txt-view';article.className='p-6 d-label';article.style.whiteSpace='pre-wrap';article.style.overflowWrap='anywhere';article.style.lineHeight='1.9';surface().append(article);applyTheme();
    const offset=Math.min(text.length-1,Math.max(0,Number(m.progress.location)||0));showText(Math.max(0,textChapters.findIndex(c=>offset>=c.start&&offset<c.end)),offset);
   }
   message(api.isGuest?'本机阅读 · 自动保存进度':'账号阅读 · 自动保存进度');
  }catch(error){identityError(error);}finally{if(epoch===generation)m.loading=false;}
 }
 async function upload(file){
  if(!file||m.loading||m.blocked)return;m.loading=true;message('正在解析书籍…');
  try{
   if(!/\.(epub|txt)$/i.test(file.name))throw Error('仅支持 EPUB 和 TXT');if(!file.size||file.size>15*1024*1024)throw Error('单本书籍需在 1 字节至 15 MiB 之间');
   const bytes=await file.arrayBuffer();let title=file.name.replace(/\.(epub|txt)$/i,''),author='';
   if(/\.epub$/i.test(file.name)){await validateEpub(bytes);const check=globalThis.ePub(undefined,{replacements:'blobUrl'});try{await check.open(bytes,'binary');await check.ready;const metadata=await check.loaded.metadata;title=metadata.title||title;author=metadata.creator||'';}finally{check.destroy();}}
   else decodeReaderText(new Uint8Array(bytes));
   const clean=(v,n)=>String(v).replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,n);const result=await api.upload(file,clean(title,200),clean(author,160));await loadShelf();notify();m.loading=false;await open(result.book);
  }catch(error){identityError(error);}finally{m.loading=false;}
 }
 async function chooseChapter(index){if(m.loading)return;const n=Number(index);if(rendition)await rendition.display(m.chapters[n].href);else showText(n);}
 async function turn(direction){if(m.loading||!m.active)return;if(rendition)await rendition[direction>0?'next':'prev']();else showText(m.chapterIndex+direction);}
 async function seek(value){if(m.loading||!m.active)return;const f=percent(Number(value)/100);if(rendition){const cfi=book.locations.cfiFromPercentage(f);if(cfi)await rendition.display(cfi);}else{const offset=Math.min(text.length-1,Math.round(f*text.length));showText(Math.max(0,textChapters.findIndex(c=>offset>=c.start&&offset<c.end)),offset);}}
 function onScroll(){if(!article||restoring||!m.active)return;const c=textChapters[m.chapterIndex],s=surface(),range=s.scrollHeight-s.clientHeight;const offset=Math.round(c.start+(range>0?s.scrollTop/range:0)*(c.end-c.start));m.progress.location=String(offset);m.progress.percentage=percent(offset/Math.max(1,text.length));scheduleSave();}
 function onKey(e){if(e.ctrlKey||e.metaKey||e.altKey||/INPUT|TEXTAREA|SELECT/.test(e.target?.tagName||''))return;if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();turn(e.key==='ArrowRight'?1:-1).catch(identityError);}}
 const checkIdentity=()=>{if(document.visibilityState==='visible')api.session().catch(identityError);};const pagehide=()=>{flush(true).catch(()=>{});};
 document.addEventListener('visibilitychange',checkIdentity);window.addEventListener('focus',checkIdentity);window.addEventListener('pagehide',pagehide);
 return {
  async init({resume=true}={}){try{await loadShelf();m.ready=true;message(api.isGuest?'游客模式 · 书籍与进度仅存本机':'已连接当前 AiTab 账号');if(resume&&m.books[0]?.lastReadAt)await open(m.books[0]);}catch(error){identityError(error);}},
  open,upload,turn,seek,chooseChapter,onScroll,onKey,flush,applyTheme,reportError:identityError,
  font(delta){m.progress.fontSize=Math.max(12,Math.min(32,m.progress.fontSize+delta));applyTheme();scheduleSave();},
  async remove(item){if(!confirm(`从${api.isGuest?'本机':'当前账号'}书架移除《${item.title}》及阅读进度？`))return;await flush();if(m.active?.id===item.id){generation++;disposeBook();m.active=null;m.chapters=[];}await api.remove(item.id);await loadShelf();notify();},
  async shelf(){await flush();generation++;disposeBook();m.active=null;m.chapters=[];await loadShelf();message(api.isGuest?'本机书架':'书架已同步');},
  destroy(){flush(true).catch(()=>{});disposed=true;generation++;clearTimeout(saveTimer);observer.disconnect();document.removeEventListener('visibilitychange',checkIdentity);window.removeEventListener('focus',checkIdentity);window.removeEventListener('pagehide',pagehide);disposeBook();}
 };
}
