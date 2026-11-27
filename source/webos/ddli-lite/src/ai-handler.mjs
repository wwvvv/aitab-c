import {readCookie,validCSRF} from '../../ddli-api/src/lib/contracts.mjs'

const reply=(status,data)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}})
export function createAiHandler({auth,origin,csrfSecret,cookieName='ddli_web_token',allowLocal=false}){
 const base=new URL(origin)
 if(base.origin!==origin||!(base.protocol==='https:'||allowLocal&&base.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(base.hostname))||typeof csrfSecret!=='string'||csrfSecret.length<32||!/^[a-zA-Z0-9_]{1,64}$/.test(cookieName)||typeof auth?.session!=='function')throw Error('Invalid AI configuration')
 return async request=>{
  const url=new URL(request.url)
  if(url.pathname!=='/dtab/ai/status')return reply(404,{code:404,msg:'Route not implemented'})
  if(request.method!=='GET')return reply(405,{code:405,msg:'Method not allowed'})
  if(url.search||request.headers.get('origin')!==origin||request.headers.get('x-dtab-client')!=='newtab-v1'||request.headers.get('sec-fetch-site')==='cross-site')return reply(403,{code:403,msg:'AI request rejected'})
  const token=readCookie(request.headers,cookieName)
  if(!token)return reply(401,{code:401,msg:'AI request rejected'})
  if(!validCSRF(request.headers.get('x-dtab-csrf'),token,csrfSecret))return reply(403,{code:403,msg:'AI request rejected'})
  try{
   if(!await auth.session(token))return reply(401,{code:401,msg:'AI request rejected'})
   return reply(200,{code:200,data:{enabled:false,reason:'AI_APP_NOT_ENABLED'}})
  }catch{return reply(503,{code:503,msg:'Service unavailable'})}
 }
}
