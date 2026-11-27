import {createHash,timingSafeEqual} from 'node:crypto';
import {isIP} from 'node:net';
import {fail} from './security.mjs';

export const ORIGIN_SECRET_HEADER='X-Aitab-Origin-Secret';
export const PUBLIC_APP_ORIGIN='https://aitab.ddli.cn';
export const DEFAULT_BACKEND_ORIGIN='https://api.aitab.de';

const sites = Object.freeze({
 aitab:Object.freeze({id:'aitab',name:'AiTab',title:'AiTab 新标签页',description:'AiTab 个性化新标签页',publicOrigin:'https://aitab.de',icon:'/ddli.cn/brand/aitab.svg'}),
 dtab:Object.freeze({id:'dtab',name:'DTab',title:'DTab 新标签页',description:'DTab 个性化新标签页',publicOrigin:'https://web.ddli.cn',icon:'/ddli.cn/brand/aitab.svg'}),
});
const secretConfigured=value=>typeof value==='string'&&value.length>=32;

function digest(value){
 return createHash('sha256').update(value).digest();
}

function matchesSecret(provided,secret){
 if(!secretConfigured(secret)||typeof provided!=='string')return false;
 return timingSafeEqual(digest(provided),digest(secret));
}

function expectedBackendOrigin(env){
 const configured=env?.BACKEND_ORIGIN;
 if(typeof configured==='string'&&configured){
  try{return new URL(configured).origin;}catch{throw fail(503,'回源入口未配置');}
 }
 return DEFAULT_BACKEND_ORIGIN;
}

function productionRequiresGateway(env){
 try{return new URL(env?.APP_ORIGIN||'').origin===PUBLIC_APP_ORIGIN;}
 catch{return false;}
}

function rewriteToPublicOrigin(request,origin=PUBLIC_APP_ORIGIN){
 const url=new URL(request.url);
 const headers=new Headers(request.headers);
 headers.delete(ORIGIN_SECRET_HEADER);
 return new Request(origin+url.pathname+url.search,new Request(request,{headers}));
}

// Gateway closed: secrets are not configured and APP_ORIGIN is not the public
// production origin. Request is unchanged; callers must not treat Host as the
// public origin and must not trust X-Forwarded-*.
export function applyOriginGateway(request,env={}){
 const current=env.ESA_ORIGIN_SECRET_CURRENT,previous=env.ESA_ORIGIN_SECRET_PREVIOUS;
 const configured=secretConfigured(current)||secretConfigured(previous);
 const origin=new URL(request.url).origin, base=new URL(env.APP_ORIGIN||PUBLIC_APP_ORIGIN);
 const isolated=env.P1_ISOLATED==='1'&&base.protocol==='http:'&&base.hostname==='127.0.0.1'&&base.origin===env.APP_ORIGIN;
 if(isolated){
  const second=new URL(base.origin);second.hostname='localhost';
  const brand=origin===base.origin?sites.aitab:origin===second.origin?sites.dtab:null;
  if(!brand)throw fail(403,'请求来源不正确');
  return {request,site:{...brand,publicOrigin:origin},authenticated:false,closed:true,registrationClosed:true};
 }
 if(origin===sites.aitab.publicOrigin)return {request,site:sites.aitab,authenticated:false,closed:true};
 if(origin==='https://ddli.aitab.de'){
  if(!configured)throw fail(503,'回源入口未配置');
  const provided=request.headers.get(ORIGIN_SECRET_HEADER);
  if(!matchesSecret(provided,current)&&!matchesSecret(provided,previous))throw fail(403,'请求来源不正确');
  return {request:rewriteToPublicOrigin(request,sites.dtab.publicOrigin),site:sites.dtab,authenticated:true,closed:false,registrationClosed:true};
 }
 if(base.origin===sites.aitab.publicOrigin||base.origin===sites.dtab.publicOrigin)throw fail(403,'请求来源不正确');
 if(!configured){
  if(productionRequiresGateway(env))throw fail(503,'回源入口未配置');
  return {request,authenticated:false,closed:true};
 }
 const provided=request.headers.get(ORIGIN_SECRET_HEADER);
 const accepted=matchesSecret(provided,current)||matchesSecret(provided,previous);
 if(!provided||!accepted)throw fail(403,'请求来源不正确');
 const backend=expectedBackendOrigin(env);
 if(new URL(request.url).origin!==backend)throw fail(403,'请求来源不正确');
 return {request:rewriteToPublicOrigin(request),authenticated:true,closed:false};
}

// Direct Cloudflare entry may use CF-Connecting-IP. After ESA back-to-origin
// the same header is the ESA node, not the visitor. A dedicated ESA-overwritten
// client IP header has not been named yet, so the ESA path does not bucket by IP.
export function clientIpForLogin(request,{allowLocal=false,gateway}={}){
 if(allowLocal||gateway?.authenticated)return undefined;
 const ip=request.headers.get('CF-Connecting-IP')||'';
 return isIP(ip)?ip:undefined;
}

export function entryErrorResponse(error){
 const status=[400,401,403,404,405,408,409,410,413,415,429,502,503].includes(error.status)?error.status:503;
 return Response.json({code:status,msg:error.status?error.message:'服务暂时不可用'},{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie, Origin','X-Content-Type-Options':'nosniff'}});
}

export function healthzHeaders(){
 return {'Cache-Control':'private, no-store','Vary':'Cookie, Origin','X-Content-Type-Options':'nosniff'};
}

export function shouldExposeHealthzDetails(gateway,allowLocal){
 return !!(gateway?.authenticated||allowLocal);
}

export function publicHealthzResponse(){
 return Response.json({ok:true},{status:200,headers:healthzHeaders()});
}
