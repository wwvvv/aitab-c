// Audited response-only adaptations for DDLI's private component transport.
// The supplied iTab files and its vendor identity remain unchanged.
import { createHash } from 'node:crypto'

export const COMPONENT_MODULES = new Map([
  ['/chunks/subscription-B_KTIULr.js', '78564f5dc2f4c502c49aa64eb9cef753beba07a77cf7e4e5fc9dedd463529db0'],
  ['/chunks/bar-DtAS4P0e.js', '34ca07f4e6f810c2eedf7e494203cb8803226f9e96177afddd0be69ddca414dc'],
  ['/chunks/subscription-CInJJUTx.js', 'caa9572f98fb6230dbc5a249d4d259c2cd7dd8e574848aaeae4ea5b9741ec307'],
  ['/chunks/Content-BDk2uY3n.js', 'ac62f05b61b26dd92d163b3dae52c970ce94cad98714552966efa4bcd7128db6'],
])
const routes = {
  '/api/member/getMemberInfo': '/subscriptions',
  '/api/membership-subscription/getCurrentSubscriptionInfo': '/status',
  '/api/membership-plan/getMemberShipList': '/subscriptions',
  '/api/membership-subscription/memberSubscribe': '/subscribe',
  '/api/membership-subscription/wxPay': '/pay',
  '/api/membership-subscription/aliPay': '/pay',
  '/api/payment-order/api/status': '/orders',
  '/api/payment-order/getCurrentUserOrder': '/orders',
  '/api/file/uploadFile': '/uploadFile',
  '/api/file/downloadFile': '/downloadFile',
  '/api/doc-conversion-records/getPage': '/records/getPage',
  '/api/doc-conversion-records/delete': '/records/delete',
  ...Object.fromEntries(['pdfConversion','pdfConversionImage','imageToPdfConversion','wordConversion','excelConversion',
    'pptConversion','mergeMorePdf','splitPdf','pdfEncrypt','pdfDecrypt','getCovertStatus'].map(name => ['/api/pdfbox/'+name, '/pdf/'+name])),
  '/api/ocr-tool/ocrImage': '/pdf/ocrImage',
}
function replace(source, before, after, count = 1) {
  if (source.split(before).length !== count + 1) throw Error('NATIVE_COMPONENT_SEAM_CHANGED')
  return source.split(before).join(after)
}
export function adaptedNativeComponents(name, original) {
  if (createHash('sha256').update(original).digest('hex') !== COMPONENT_MODULES.get(name)) throw Error('NATIVE_COMPONENT_HASH_CHANGED')
  let source = original
  if (name === '/chunks/subscription-B_KTIULr.js') {
    const transport = `const __aitabRoutes=${JSON.stringify(routes)};const m=Object.assign(config=>{const path=__aitabRoutes[config.url];if(!path)throw Error("此组件接口尚未开放");const session=window.__DTAB_SESSION_UI__;if(!session?.componentRequest)throw Error("DDLI 会话组件未加载，请刷新重试");let body=config.data;if(Object.entries(config.headers||{}).some(([k,v])=>k.toLowerCase()==="content-type"&&String(v).startsWith("multipart/form-data"))&&!(body instanceof FormData)){const form=new FormData;for(const [k,v]of Object.entries(body||{}))if(v!==undefined&&v!==null)for(const value of Array.isArray(v)?v:[v])form.append(k,value);body=form}return Promise.resolve(session.componentRequest(path,{method:(config.method||"GET").toUpperCase(),body,params:path==="/orders"?{}:config.params})).catch(error=>{e(()=>import("./vendor-element-plus-CRt18gND.js").then(e=>e.al),__vite__mapDeps([0,1,2,3,4,5])).then(module=>module.ElMessage({type:"error",message:error.message||"组件请求失败",duration:5000,showClose:!0})).catch(()=>{});throw error})},{get:(url,config={})=>m({...config,url,method:"GET"}),post:(url,data,config={})=>m({...config,url,data,method:"POST"}),delete:(url,config={})=>m({...config,url,method:"DELETE"})});`
    source = replace(source, 'const m=i.create({baseURL:n,timeout:5e4});', transport)
    // No vendor fingerprint, authorization header, logout or payment interceptor.
    const start = source.indexOf('m.interceptors.request.use('), end = source.indexOf(';export{', start)
    if (start < 0 || end < start) throw Error('NATIVE_COMPONENT_SEAM_CHANGED')
    source = source.slice(0, start) + source.slice(end + 1)
  }
  if (name === '/chunks/bar-DtAS4P0e.js') {
    source = replace(source, 'const X=t(()=>!!L.value._id)', 'const X=t(()=>!!(L.value.username&&window.__DTAB_SESSION_UI__?.status().loggedIn))')
    const before = 'async function le(){if(!X.value)return;let e={membershipCode:G.type};const s=(await C(e)).data;Q.value.subscribed=!!(null==s?void 0:s.id),Q.value.subscribed&&(Q.value.endTime=s.endTime),Q.value.times=s.availableTimes,Q.value.name=s.membershipName,Q.value.usedTimes=s.maxTimes-s.availableTimes,Q.value.maxTimes=s.maxTimes}'
    source = replace(source, before, 'async function le(){if(!X.value)return;try{const s=(await C({membershipCode:G.type})).data;Q.value={...Q.value,subscribed:!1,name:"本地工具",operations:s.operations||[]}}catch{Q.value.operations=[]}}')
    source = replace(source, 'canUse:function(){return!(Q.value.times<=0)}', 'canUse:function(){return X.value&&Q.value.operations?.length>0}')
    source = replace(source, 'd("div",q," 已使用 "+h(Q.value.usedTimes)+"/"+h(Q.value.maxTimes),1)', 'd("div",q," 文件与历史保留15分钟；未开通付费订阅 ")')
    source = source.split('J.value=!0').join('ae()')
    source = replace(source, '登录得免费次数', '登录使用本地工具')
    source = replace(source, '"立即购买"', '"服务状态"')
    source = replace(source, '"解锁更多"+h(Q.value.name)+"次数"', '"查看已开放功能"')
  }
  if (name === '/chunks/subscription-CInJJUTx.js') {
    source = replace(source, 'R=n(()=>!!P.value._id)', 'R=n(()=>!!(P.value.username&&window.__DTAB_SESSION_UI__?.status().loggedIn))')
    source = replace(source, '"我的权益"', '"DDLI 组件服务"')
    source = replace(source, '(p(!0),u(c,null,j(w.value', 'v("p",{class:"d-sub mt-2"},"本地工具按已开放能力使用；未开通付费订阅或支付。转换文件与历史仅保留15分钟，服务重启后清理。"),(p(!0),u(c,null,j(w.value')
    source = replace(source, '登录后订阅更多功能', '登录后查看 DDLI 本地工具服务状态')
    source = replace(source, '登录/注册', '登录 DDLI')
  }
  if (name === '/chunks/Content-BDk2uY3n.js') {
    source = replace(source, 'i.value._id?"phone"', '(i.value.username&&window.__DTAB_SESSION_UI__?.status().loggedIn)?"phone"')
    source = replace(source, 'N(a)._id?', '(N(a).username&&window.__DTAB_SESSION_UI__?.status().loggedIn)?')
    // The native progress component must end on transport/identity failures too.
    source = replace(source, 'const e=await hl(t.id);', 'const e=await Promise.resolve().then(()=>hl(t.id)).catch(()=>({code:503}));')
    source = replace(source, 'e.data.postConversionAddress.split(".").pop()', '(e.data.content?.split(".").pop()||"bin")')
    source = replace(source, '仅保留近30天数据', '仅保留15分钟；服务重启后清理，请及时下载')
    source = replace(source, '(null==(l=e.postConversionAddress)?void 0:l.split(".").pop())||', 'e.content?.split(".").pop()||')
    for (const title of ['Word转PDF','Excel转PDF','PPT转PDF','PDF加密','PDF解密','OCR识别'])
      source = replace(source, 'name:'+JSON.stringify(title), 'disabled:!0,name:'+JSON.stringify(title+'（未开放）'))
    source = replace(source, 'onClick:l=>function(e){p.value=!1,c.value&&c.value.clear(e.name),o.value=e.name}(e)',
      'style:e.disabled?{opacity:.45,cursor:"not-allowed"}:null,"aria-disabled":!!e.disabled,title:e.disabled?"此功能尚未接入 DDLI":null,onClick:l=>function(e){if(e.disabled)return;p.value=!1,c.value&&c.value.clear(e.name),o.value=e.name}(e)')
    source = replace(source, 'subtitle:e.subtitle||"将你的"+e.name.replace(" 转 ","转换为")',
      'subtitle:e.subtitle||(!e.toPdf&&["word","excel"].includes(e.type)?"导出文字内容，不重建原版式或表格；扫描件暂不支持 OCR":!e.toPdf&&e.type==="ppt"?"每页转为幻灯片图片，非可编辑文字":"将你的"+e.name.replace(" 转 ","转换为"))')
    source = source.split('format:".jpg,.jpeg,.png,.bmp"').join('format:".jpg,.jpeg,.png"')
    source = source.split('>50?s.error("文件超过50MB")').join('>15?s.error("文件超过15MiB")')
    source = source.split('请开通会员解锁更多次数').join('请先登录，并选择已开放的本地工具')
  }
  return source
}
