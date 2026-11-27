import {createHash,createHmac,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import captcha from 'trek-captcha';
import {session,guardedBatch,fail} from './security.mjs';
import {readCookie,validCSRF} from '../../webos/ddli-api/src/lib/contracts.mjs';

const reply=(status,data)=>Response.json(status===200?{code:200,data}:{code:status,msg:data},{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie, Origin','X-Content-Type-Options':'nosniff'}});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
async function body(request){
 if(!/^application\/json(?:\s*;|\s*$)/i.test(request.headers.get('content-type')||''))throw fail(415,'请使用 JSON 格式');
 if(!request.body)throw fail(400,'请求内容为空');
 const reader=request.body.getReader(),chunks=[];let size=0;
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>16384){await reader.cancel();throw fail(413,'请求内容过大');}chunks.push(value);}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 }catch(error){if(error.status)throw error;throw fail(400,'请求内容无效');}finally{reader.releaseLock();}
}
const visitorCookie='ddli_feedback_visitor',lifetime=5*60*1000;
const visitorPattern=/^[A-Za-z0-9_-]{43}$/;
const digest=value=>createHash('sha256').update(value).digest('hex');
const answerHash=(secret,nonce,answer)=>createHmac('sha256',secret).update('feedback-image-answer:'+nonce+':'+answer).digest('hex');
const sign=(payload,secret)=>{
 const encoded=Buffer.from(JSON.stringify(payload)).toString('base64url');
 return encoded+'.'+createHmac('sha256',secret).update('feedback:'+encoded).digest('base64url');
};
function verifyToken(value,kind,visitor,secret,{allowExpired=false}={}){
 if(typeof value!=='string'||value.length>2048)throw fail(403);
 const parts=value.split('.');
 if(parts.length!==2||!/^[A-Za-z0-9_-]+$/.test(parts[0])||!/^[A-Za-z0-9_-]{43}$/.test(parts[1]))throw fail(403);
 const expected=createHmac('sha256',secret).update('feedback:'+parts[0]).digest(),actual=Buffer.from(parts[1],'base64url');
 if(actual.length!==expected.length||!timingSafeEqual(actual,expected))throw fail(403);
 let payload;try{payload=JSON.parse(Buffer.from(parts[0],'base64url').toString('utf8'));}catch{throw fail(403);}
 const now=Date.now();
 if(!payload||payload.kind!==kind||payload.visitor!==digest(visitor)||!visitorPattern.test(payload.nonce)||!Number.isSafeInteger(payload.issuedAt)||!Number.isSafeInteger(payload.expiresAt)||payload.expiresAt!==payload.issuedAt+lifetime||payload.issuedAt>now||(!allowExpired&&payload.expiresAt<=now))throw fail(403);
 return payload;
}
export function createFeedbackHandler({db,origin,csrfSecret,cookieName='ddli_web_token'}){
 return async request=>{
  try{
   const url=new URL(request.url),admin=url.pathname==='/dtab/admin/feedback',challenge=url.pathname==='/dtab/feedback/challenge',verify=url.pathname==='/dtab/feedback/verify';
   if(!admin&&!challenge&&!verify&&url.pathname!=='/dtab/feedback')throw fail(404);
   if(request.method!==(admin?'GET':'POST'))throw fail(405);
   const requestOrigin=request.headers.get('origin');
   if(url.origin!==origin||(requestOrigin&&requestOrigin!==origin)||(!admin&&requestOrigin!==origin)||request.headers.get('sec-fetch-site')==='cross-site'||request.headers.get('x-dtab-client')!=='newtab-v1')throw fail(403);
   if(admin){
    const token=readCookie(request.headers,cookieName);
    await session(db,token,{admin:true});
    if(!validCSRF(request.headers.get('x-dtab-csrf'),token,csrfSecret))throw fail(403);
    if([...url.searchParams.keys()].some(k=>!['before','limit'].includes(k))||url.searchParams.getAll('before').length>1||url.searchParams.getAll('limit').length>1)throw fail(400,'查询参数无效');
    const before=url.searchParams.get('before'),limitValue=url.searchParams.get('limit');
    if(before!==null&&(!/^\d+$/.test(before)||!Number.isSafeInteger(Number(before)))||limitValue!==null&&(!/^\d+$/.test(limitValue)||Number(limitValue)<1||Number(limitValue)>50))throw fail(400,'查询参数无效');
    const limit=limitValue===null?50:Number(limitValue);
    const [result]=await guardedBatch(db,token,[db.prepare("SELECT f.id,COALESCE(m.username,'访客') AS username,f.category,f.content,f.contact,f.version,f.created_at AS createdAt FROM feedback f LEFT JOIN members m ON m.id=f.owner_id WHERE (? IS NULL OR f.created_at<?) ORDER BY f.created_at DESC LIMIT ?").bind(before===null?null:Number(before),before===null?null:Number(before),limit+1)],{admin:true});
    const items=result.results.slice(0,limit);return reply(200,{items,nextCursor:result.results.length>limit?String(items.at(-1).createdAt):null});
   }
   if(url.search)throw fail(400,'查询参数无效');
   const input=await body(request);
   if(!input||typeof input!=='object'||Array.isArray(input))throw fail(400,'请求内容无效');
   let visitor=readCookie(request.headers,visitorCookie);
   if(challenge){
    if(Object.keys(input).length)throw fail(400,'请求内容无效');
    const fresh=!visitorPattern.test(visitor||'');
    if(fresh)visitor=randomBytes(32).toString('base64url');
    const {token,buffer}=await captcha();
    const issuedAt=Date.now(),nonce=randomBytes(32).toString('base64url'),payload={kind:'image-challenge',visitor:digest(visitor),nonce,issuedAt,expiresAt:issuedAt+lifetime,answerHash:answerHash(csrfSecret,nonce,token.toLowerCase())};
    const response=reply(200,{challenge:sign(payload,csrfSecret),image:'data:image/gif;base64,'+buffer.toString('base64')});
    if(fresh)response.headers.append('Set-Cookie',`${visitorCookie}=${visitor}; Path=/dtab/feedback; HttpOnly; SameSite=Strict${url.protocol==='https:'?'; Secure':''}`);
    return response;
   }
   if(!visitorPattern.test(visitor||''))throw fail(403);
   if(verify){
    if(Object.keys(input).some(k=>!['challenge','answer'].includes(k)))throw fail(400,'验证内容无效');
    if(typeof input.answer!=='string'||!/^[a-z]{5}$/i.test(input.answer.trim()))throw fail(400,'验证内容无效');
    const payload=verifyToken(input.challenge,'image-challenge',visitor,csrfSecret);
    if(typeof payload.answerHash!=='string'||!/^[0-9a-f]{64}$/.test(payload.answerHash))throw fail(403);
    const actual=Buffer.from(answerHash(csrfSecret,payload.nonce,input.answer.trim().toLowerCase()),'hex'),expected=Buffer.from(payload.answerHash,'hex');
    if(!timingSafeEqual(actual,expected))throw fail(403);
    const {answerHash:_,...proof}=payload;
    return reply(200,{verification:sign({...proof,kind:'image-verification'},csrfSecret)});
   }
   if(Object.keys(input).some(k=>!['requestId','category','content','contact','version','verification'].includes(k))||typeof input.requestId!=='string'||!uuid.test(input.requestId)||!['bug','suggestion','other'].includes(input.category)||typeof input.content!=='string'||typeof input.contact!=='string'||typeof input.version!=='string'||!/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(input.version))throw fail(400,'反馈内容无效');
   const content=input.content.trim(),contact=input.contact.trim(),requestId=input.requestId.toLowerCase();
   if(!content||content.length>4000||!contact||contact.length>200)throw fail(400,'反馈内容长度超出限制');
   const proof=verifyToken(input.verification,'image-verification',visitor,csrfSecret,{allowExpired:true}),visitorKey=digest(visitor);
   const select=db.prepare('SELECT id,verification_id,category,content,contact,version,created_at AS createdAt FROM feedback WHERE visitor_key=? AND request_id=?').bind(visitorKey,requestId);
   const existing=await select.first();
   if(existing){
    if(existing.category!==input.category||existing.content!==content||existing.contact!==contact||existing.version!==input.version)throw fail(409,'该请求编号已用于其他反馈');
    if(existing.verification_id!==proof.nonce)throw fail(403);
    return reply(200,{id:existing.id,createdAt:existing.createdAt});
   }
   if(proof.expiresAt<=Date.now())throw fail(403);
   const insert=db.prepare('INSERT INTO feedback(id,owner_id,visitor_key,request_id,verification_id,category,content,contact,version,created_at) VALUES(?,NULL,?,?,?,?,?,?,?,MAX(?,COALESCE((SELECT MAX(created_at)+1 FROM feedback),0))) ON CONFLICT DO NOTHING').bind(randomUUID(),visitorKey,requestId,proof.nonce,input.category,content,contact,input.version,Date.now());
   const results=await db.batch([insert,select]);const row=results[1].results[0];
   if(!row)throw fail(403);
   if(row.category!==input.category||row.content!==content||row.contact!==contact||row.version!==input.version)throw fail(409,'该请求编号已用于其他反馈');
   if(row.verification_id!==proof.nonce)throw fail(403);
   return reply(200,{id:row.id,createdAt:row.createdAt});
  }catch(error){const status=[400,401,403,404,405,409,413,415].includes(error?.status)?error.status:500;return reply(status,status===500?'反馈服务暂时不可用，请稍后重试':error.message);}
 };
}
