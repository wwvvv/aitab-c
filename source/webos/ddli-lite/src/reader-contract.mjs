// Small, shared contract for the first-party EPUB/TXT library.
export const READER_MAX_FILE_BYTES = 15 * 1024 * 1024;
export const READER_MAX_BOOKS = 50;
export const READER_MAX_LIBRARY_BYTES = 150 * 1024 * 1024;
export const READER_UPLOAD_LIMIT = READER_MAX_FILE_BYTES + 65536;
export const READER_DEFAULT_PROGRESS = Object.freeze({location:'',percentage:0,chapter:'',fontSize:18,theme:'light'});
export const readerFailure = (status,message) => Object.assign(new Error(message),{status});
export function readerBookId(value){
 if(typeof value!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value))throw readerFailure(400,'书籍编号无效');
 return value.toLowerCase();
}
export function readerRoute(path){
 if(path==='/dtab/reader/books')return {action:'books',methods:['GET','POST']};
 const match=/^\/dtab\/reader\/books\/([a-f0-9-]{36})(?:\/(file|progress|lightread))?$/.exec(path);
 if(!match)return null;
 try{const id=readerBookId(match[1]),action=match[2]||'remove';return {id,action,methods:action==='file'?['GET']:['progress','lightread'].includes(action)?['PUT']:['DELETE']};}catch{return null;}
}
export function readerMetadata(input){
 if(!input||!['epub','txt'].includes(input.format))throw readerFailure(400,'仅支持 EPUB 和 TXT');
 const text=(value,max)=>{if(typeof value!=='string'||value.length>max||/[\x00-\x1f\x7f]/.test(value))throw readerFailure(400,'书籍信息格式不正确');return value.trim();};
 const title=text(input.title||'',200),author=text(input.author||'',160);
 if(!title)throw readerFailure(400,'书名不能为空');
 return {title,author,format:input.format};
}
export function readerProgress(input){
 const fields=['location','percentage','chapter','fontSize','theme'];
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==fields.length||Object.keys(input).some(k=>!fields.includes(k)))throw readerFailure(400,'阅读进度格式不正确');
 if(typeof input.location!=='string'||input.location.length>2048||/[\x00-\x1f\x7f]/.test(input.location)||typeof input.chapter!=='string'||input.chapter.length>200||/[\x00-\x1f\x7f]/.test(input.chapter)||!Number.isFinite(input.percentage)||input.percentage<0||input.percentage>1||!Number.isInteger(input.fontSize)||input.fontSize<12||input.fontSize>32||!['light','sepia','dark'].includes(input.theme))throw readerFailure(400,'阅读进度超出允许范围');
 return Object.fromEntries(fields.map(k=>[k,input[k]]));
}

// LightRead locations are separate from the legacy paginator in the existing JSONB.
export function readerLightReadPatch(input){
 const stringFields={title:200,author:160,fileName:256,description:4096,language:80,location:4096,source:200};
 const numberFields={progress:1,lastReadAt:8640000000000000,addedAt:8640000000000000,readingSeconds:315360000,pinnedAt:8640000000000000};
 if(!input||typeof input!=='object'||Array.isArray(input)||!Object.keys(input).length)throw readerFailure(400,'轻阅数据格式不正确');
 const result={};
 for(const [key,value] of Object.entries(input)){
  if(Object.hasOwn(stringFields,key)){
   if(typeof value!=='string'||value.length>stringFields[key]||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value))throw readerFailure(400,'轻阅文字字段无效');
   if(key!=='description'&&/[\r\n\t]/.test(value))throw readerFailure(400,'轻阅文字字段无效');
   if(key==='title'&&!value.trim())throw readerFailure(400,'书名不能为空');
   result[key]=key==='description'||key==='location'?value:value.trim();
  }else if(Object.hasOwn(numberFields,key)){
   if(!Number.isFinite(value)||value<0||value>numberFields[key])throw readerFailure(400,'轻阅数值字段无效');
   result[key]=value;
  }else if(key==='tags'){
   if(!Array.isArray(value)||value.length>32||value.some(s=>typeof s!=='string'||s.length>64||/[\x00-\x1f\x7f]/.test(s)))throw readerFailure(400,'书籍标签无效');
   result.tags=value;
  }else if(key==='kind'&&['book','paper'].includes(value))result.kind=value;
  else throw readerFailure(400,'轻阅字段不支持');
 }
 return result;
}

