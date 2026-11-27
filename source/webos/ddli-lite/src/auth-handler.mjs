import { csrfFor, validCSRF, readCookie } from '../../ddli-api/src/lib/contracts.mjs'

const routes = new Map([
  ['/dtab/auth/register', 'POST'], ['/dtab/auth/registration', 'GET'], ['/dtab/auth/login', 'POST'], ['/dtab/auth/session', 'GET'], ['/dtab/auth/logout', 'POST'], ['/dtab/auth/password', 'POST'],
  ['/dtab/auth/profile', 'POST'], ['/dtab/auth/delete-account', 'POST'],
])
const reply = (status, body, headers={}, cookies=[]) => {
  const response=Response.json(body,{status,headers:{
    'Cache-Control':'private, no-store','Vary':'Cookie, Origin','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',...headers,
  }})
  for(const cookie of cookies)response.headers.append('Set-Cookie',cookie)
  return response
}
async function loginBody(request, fields=['username','password']) {
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') || '')) throw {status:415}
  if (!request.body) throw {status:400}
  const reader=request.body.getReader(), chunks=[]
  let size=0
  try {
    for (;;) {
      const {done,value}=await reader.read()
      if(done)break
      size+=value.byteLength
      if(size>45000){await reader.cancel();throw {status:413}}
      chunks.push(value)
    }
    const body=JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if(!body || typeof body!=='object' || Array.isArray(body) ||
      Object.keys(body).some(key=>!fields.includes(key)))throw {status:400}
    // Avatar is a data-URL PNG with its own bound in profileUpdate (400 if invalid
    // or over 43714 chars). A 9000-char cap belongs only to short text fields, so a
    // legal or merely-invalid avatar is not turned into 413.
    const textLimit=new Set(['username','password','currentPassword','newPassword','nickname']);
    for (const [key,value] of Object.entries(body)) {
      if (typeof value !== 'string') throw {status:400}
      if (textLimit.has(key) && value.length > 9000) throw {status:413}
    }
    return body
  } catch(error){throw {status:error.status||400}}
  finally{reader.releaseLock()}
}

export function createAuthHandler({auth,origin,csrfSecret,allowLocal=false,cookieName="ddli_web_token",loginClient}) {
  const parsed=new URL(origin)
  const local=allowLocal && parsed.protocol==='http:' && ['127.0.0.1','localhost','[::1]'].includes(parsed.hostname)
  if(parsed.origin!==origin || (!local && parsed.protocol!=='https:') || typeof csrfSecret!=='string' ||
      csrfSecret.length<32 || !auth || ['login','session','logout'].some(key=>typeof auth[key]!=='function')) throw Error('Invalid auth configuration')
  // Agent endpoints have their own namespace outside /dtab. Retire the old
  // path-scoped cookie before issuing its root-scoped replacement.
  const cookie=(token,age=3600,path='/')=>`${cookieName}=${token}; HttpOnly; SameSite=Strict; Path=${path}; Max-Age=${age}${parsed.protocol==='https:'?'; Secure':''}`
  const cookies=(token,age=3600)=>[cookie('',0,'/dtab'),cookie(token,age)]
  const data=(session,token)=>({authenticated:true,user:{userId:'ddli-pg-v1:'+session.user.id,
    username:session.user.username||'',nickname:session.user.nickname||'',email:session.user.email||'',phone:'',avatar:session.user.avatar||''},
    csrfToken:csrfFor(token,csrfSecret),expiresAt:session.expiresAt})
  return async request=>{
    const path=new URL(request.url).pathname
    if(!routes.has(path))return reply(404,{code:404,msg:'Unknown DDLI route'})
    if(request.method!==routes.get(path))return reply(405,{code:405,msg:'Method not allowed'})
    if(request.method!=='GET' && (request.headers.get('origin')!==origin ||
      request.headers.get('x-dtab-client')!=='newtab-v1'))return reply(403,{code:403,msg:'Origin or client header invalid'})
    try{
      if(path==='/dtab/auth/registration')return reply(200,{code:200,data:await auth.registrationStatus()})
      if(path==='/dtab/auth/register'){const input=await loginBody(request);return reply(200,{code:200,data:await auth.register(input.username,input.password)})}
      if(path==='/dtab/auth/login'){
        const input=await loginBody(request)
        const result=await auth.login(input.username,input.password,loginClient)
        return reply(200,{code:200,data:data(result,result.token)},{},cookies(result.token))
      }
      const token=readCookie(request.headers,cookieName)
      const session=await auth.session(token)
      if(path==='/dtab/auth/session')return session ? reply(200,{code:200,data:data(session,token)},{},cookies(token,Math.max(0,Math.min(3600,Math.ceil((new Date(session.expiresAt).getTime()-Date.now())/1000))))) : reply(401,{code:401,msg:'Authentication required'})
      if(['/dtab/auth/password','/dtab/auth/profile','/dtab/auth/delete-account'].includes(path) && !session)return reply(401,{code:401,msg:'Authentication required'})
      if(session && !validCSRF(request.headers.get('x-dtab-csrf'),token,csrfSecret))return reply(403,{code:403,msg:'CSRF validation failed'})
      if(path==='/dtab/auth/profile'){
        const input=await loginBody(request,['nickname','avatar'])
        await auth.updateProfile(token,input)
        const updated=await auth.session(token)
        if(!updated)return reply(401,{code:401,msg:'Authentication required'})
        return reply(200,{code:200,data:data(updated,token)})
      }
      if(path==='/dtab/auth/delete-account'){
        const input=await loginBody(request,['currentPassword'])
        await auth.deleteAccount(token,input.currentPassword)
      }else if(path==='/dtab/auth/password'){
        const input=await loginBody(request,['currentPassword','newPassword'])
        await auth.changePassword(token,input.currentPassword,input.newPassword)
      }else{
        // Unknown/revoked sessions may clear their local cookie without a CSRF
        // token. Origin and client-header gates are still mandatory.
        await auth.logout(token)
      }
      return reply(200,{code:200,data:{authenticated:false}},{},cookies('',0))
    }catch(error){
      const status=[400,401,403,409,413,415,429].includes(error.status)?error.status:502
      const msg=path==='/dtab/auth/delete-account'&&status===409?'请先删除或清理账号中的文件及其引用；如仍无法注销，请联系管理员':path==='/dtab/auth/delete-account'&&status===403?'管理员账号不能自行注销':path==='/dtab/auth/password' && status===400?'当前密码不正确，或新密码不符合要求':path==='/dtab/auth/profile'&&status===400?'昵称或头像不符合要求':'Authentication unavailable or credentials invalid'
      return reply(status,{code:status,msg},status===429?{'Retry-After':'60'}:{})
    }
  }
}
