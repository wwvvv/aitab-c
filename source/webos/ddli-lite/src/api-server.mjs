import {createServer} from 'node:http'
import {Readable} from 'node:stream'
import {createServiceVerifier,serviceForwardHeaders} from './service-auth.mjs'
import {boundedBytes} from './https-proxy.mjs'
import {transportMethods,canonicalTransportPath,requestBodyLimit,responseBodyLimit,requestTimeoutMs} from './cloud-routes.mjs'
import {transportResponseHeaders,siteRedirectHeaders} from './component-transport.mjs'

export async function startApiServer({runtime,key,apiOrigin,port=38283,probe=false,logger}){
  const address=new URL(apiOrigin)
  if(address.origin!==apiOrigin||address.protocol!=='https:'||address.username||address.password||!runtime?.handle)throw Error('API_CONFIG_INVALID')
  const verify=createServiceVerifier({key})
  const server=createServer(async(req,res)=>{
    const started=Date.now(),controller=new AbortController(),timer=setTimeout(()=>controller.abort(),requestTimeoutMs((req.url||'').split('?')[0]))
    const abort=()=>controller.abort();res.once('close',abort)
    const reject=status=>{res.writeHead(status,{'cache-control':'no-store'});res.end()}
    try{
      // This endpoint is local readiness only: exact local Host, peer, path and
      // method. Public-host /healthz and all other API requests still need HMAC.
      if(req.url==='/healthz'){
        const local=req.socket.remoteAddress==='127.0.0.1'||req.socket.remoteAddress==='::ffff:127.0.0.1'
        if(!local||req.headers.host!=='127.0.0.1:'+server.address().port)return reject(403)
        if(!['GET','HEAD'].includes(req.method))return reject(405)
        let ready=false
        try{await runtime.pool.query('SELECT 1');ready=true}catch{}
        res.writeHead(ready?200:503,{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff'})
        return res.end(req.method==='HEAD'?undefined:JSON.stringify({ready}))
      }
      if(req.headers.host!==address.host||!req.url?.startsWith('/')||req.url.startsWith('//'))return reject(403)
      const url=new URL(req.url,apiOrigin)
      const methods=canonicalTransportPath(req.url)&&transportMethods(url.pathname)
      if(url.pathname.startsWith('/dtab/')||url.pathname.startsWith('/ddli-ai/')||!methods||url.pathname==='/ddli.cn/probe'&&!probe)return reject(404)
      if(!methods.includes(req.method))return reject(405)
      const headers=new Headers(req.headers),body=await boundedBytes(Readable.toWeb(req),requestBodyLimit(url.pathname,headers),controller.signal)
      if(!verify({method:req.method,target:req.url,headers,body}))return reject(403)
      const origin=headers.get('origin')
      if(headers.has('origin')&&origin!==runtime.config.origin||!['GET','HEAD'].includes(req.method)&&origin!==runtime.config.origin)return reject(403)
      let response
      if(url.pathname==='/ddli.cn/probe'){
        const {rows:[row]}=await runtime.pool.query("SELECT current_setting('server_version_num')::int AS version, (SELECT version FROM aitab_lite.schema_version) AS schema, ssl, pg_stat_ssl.version AS tls FROM pg_stat_ssl WHERE pid=pg_backend_pid()")
        response=Response.json({pgMajor:Math.floor(row.version/10000),schema:row.schema,ssl:row.ssl,tls:row.tls})
      }else{
        const forwarded=new Headers()
        for(const name of serviceForwardHeaders)if(headers.has(name))forwarded.set(name,headers.get(name))
        const request=new Request(runtime.config.origin+req.url,{method:req.method,headers:forwarded,signal:controller.signal,...(['GET','HEAD'].includes(req.method)?{}:{body})})
        response=await runtime.handle(request)
      }
      if(response.status>=300&&response.status<400){
        await response.body?.cancel()
        let output
        try{output=siteRedirectHeaders(url.pathname,req.method,response)}catch{return reject(502)}
        res.writeHead(302,Object.fromEntries(output));return res.end()
      }
      const data=await boundedBytes(response.body,responseBodyLimit(url.pathname,response),controller.signal)
      const output=transportResponseHeaders(response),out=Object.fromEntries(output)
      const cookies=output.getSetCookie();if(cookies.length)out['set-cookie']=cookies
      res.writeHead(response.status,out);res.end(req.method==='HEAD'||[204,205,304].includes(response.status)?undefined:data)
    }catch{if(!res.headersSent)reject(503);else res.destroy()}
    finally{
      clearTimeout(timer);res.removeListener('close',abort)
      // No path, URL, body, headers, errors or credentials enter this audit event.
      try{logger?.({event:'api_request',method:['GET','HEAD','POST','PUT','DELETE','PATCH','OPTIONS'].includes(req.method)?req.method:'OTHER',status:res.statusCode,durationMs:Date.now()-started})}catch{}
    }
  })
  server.requestTimeout=65000;server.headersTimeout=10000;server.keepAliveTimeout=5000
  server.setTimeout(65000,socket=>socket.destroy())
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve)})
  return {port:server.address().port,close:()=>new Promise(resolve=>{server.close(resolve);server.closeIdleConnections()})}
}
