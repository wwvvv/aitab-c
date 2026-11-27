import test from 'node:test'
import http from 'node:http'
const fetchHttp=(url,{headers})=>new Promise((resolve,reject)=>{http.get(url,{headers:Object.fromEntries(headers)},res=>{const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({status:res.statusCode,json:async()=>JSON.parse(Buffer.concat(chunks).toString())}))}).on('error',reject)})
import assert from 'node:assert/strict'
import {startApiServer} from '../src/api-server.mjs'
import {signServiceRequest} from '../src/service-auth.mjs'
test('real loopback API transport rejects unsigned and accepts signed diagnostics',async()=>{
 const key='a'.repeat(64);let queries=0
 const runtime={config:{origin:'https://site.example'},handle:async()=>new Response('fixture'),pool:{query:async()=>{queries++;return {rows:[{version:180006,schema:2,ssl:true,tls:'TLSv1.3'}]}}}}
 const server=await startApiServer({runtime,key,apiOrigin:'https://tabapi.ddli.cn',port:0,probe:true})
 try{
  const address=`http://127.0.0.1:${server.port}/ddli.cn/probe`,headers=new Headers({host:'tabapi.ddli.cn'})
  assert.equal((await fetchHttp(address,{headers})).status,403);assert.equal(queries,0)
  for(const [k,v]of Object.entries(signServiceRequest({key,method:'GET',target:'/ddli.cn/probe',headers,body:Buffer.alloc(0)})))headers.set(k,v)
  const response=await fetchHttp(address,{headers});assert.equal(response.status,200);assert.equal((await response.json()).ssl,true)
  assert.equal((await fetchHttp(address,{headers})).status,403);assert.equal(queries,1)
 }finally{await server.close()}
})
