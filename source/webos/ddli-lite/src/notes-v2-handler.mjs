import {readCookie,validCSRF} from '../../ddli-api/src/lib/contracts.mjs';
const reply=(status,data)=>Response.json(data,{status,headers:{'Cache-Control':'no-store',
  'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
async function body(request){
  if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))throw {status:415};
  if(!request.body)throw {status:400};
  const reader=request.body.getReader(),chunks=[];let size=0;
  try{
    for(;;){const {done,value}=await reader.read();if(done)break;
      size+=value.byteLength;if(size>3000000){await reader.cancel();throw {status:413};}chunks.push(value);}
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }catch(error){throw {status:error.status||400};}finally{reader.releaseLock();}
}
export function createNotesHandler({notes,origin,csrfSecret,cookieName='ddli_web_token',allowLocal=false}){
  const url=new URL(origin);
  if(url.origin!==origin||!(url.protocol==='https:'||allowLocal&&url.protocol==='http:'&&
    ['127.0.0.1','localhost'].includes(url.hostname))||typeof csrfSecret!=='string'||csrfSecret.length<32||
    !/^[a-zA-Z0-9_]{1,64}$/.test(cookieName))throw Error('Invalid notes configuration');
  return async request=>{
    const url=new URL(request.url);
    if(!['/dtab/notes/sync','/dtab/notes/push'].includes(url.pathname))return reply(404,{code:404,msg:'Route not implemented'});
    if(request.method!=='POST')return reply(405,{code:405,msg:'Method not allowed'});
    try{
      if(url.origin!==origin||url.search||request.headers.get('origin')!==origin||
        request.headers.get('x-dtab-client')!=='newtab-v1')throw {status:403};
      const token=readCookie(request.headers,cookieName);
      if(!token)throw {status:401};
      if(!validCSRF(request.headers.get('x-dtab-csrf'),token,csrfSecret))throw {status:403};
      const input=await body(request);
      const data=await notes[url.pathname.endsWith('/sync')?'sync':'push'](token,input);
      return reply(200,{code:200,data});
    }catch(error){const status=[400,401,403,409,413,415].includes(error.status)?error.status:502;
      return reply(status,{code:status,msg:status===409?'便签状态已变化，请重新同步':'便签同步请求未完成'});}
  };
}
