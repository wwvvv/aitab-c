import {a1 as reactive} from '/chunks/vendor-vue-Nq1w0RH7.js'

// Public throughput/latency uses Cloudflare. Site timings are HTTP requests,
// including DNS/TLS and browser overhead, not ICMP ping.
export function startSpeedTest(websites){
  const controller=new AbortController()
  const result=reactive({downloadSpeed:0,uploadSpeed:0,latency:0,finished:false,error:false,promise:null,abort:()=>controller.abort()})
  const request=async(url,options={})=>{
    const response=await fetch(url,{...options,signal:controller.signal,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'})
    if(!response.ok)throw Error('SPEED_TEST_HTTP_'+response.status)
    return response
  }
  result.promise=(async()=>{
    let start=performance.now()
    const download=await request('https://speed.cloudflare.com/__down?bytes=10000000')
    const reader=download.body.getReader();let bytes=0
    for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;result.downloadSpeed=bytes*8/(performance.now()-start)/1000}
    if(!bytes)throw Error('SPEED_TEST_EMPTY')
    const data=new Uint8Array(2000000)
    for(let i=0;i<data.length;i+=65536)crypto.getRandomValues(data.subarray(i,Math.min(i+65536,data.length)))
    start=performance.now()
    await request('https://speed.cloudflare.com/__up',{method:'POST',body:data,headers:{'content-type':'application/octet-stream'}})
    result.uploadSpeed=data.byteLength*8/(performance.now()-start)/1000
    let total=0
    for(let i=0;i<5;i++){start=performance.now();const response=await request('https://speed.cloudflare.com/__down?bytes=1');await response.arrayBuffer();total+=performance.now()-start}
    result.latency=total/5
    for(const site of websites){
      if(controller.signal.aborted)break
      start=performance.now()
      try{
        await fetch(site.test,{mode:'no-cors',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(10000)])})
        site.value=Number((performance.now()-start).toFixed(1))
      }catch{if(!controller.signal.aborted)site.value=null}
    }
  })().catch(()=>{if(!controller.signal.aborted)result.error=true}).finally(()=>{result.finished=true})
  return result
}
