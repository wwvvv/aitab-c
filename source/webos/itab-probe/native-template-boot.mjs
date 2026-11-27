import {createHash} from 'node:crypto'
export const templateDeliveryEnabled=origin=>['http://127.0.0.1:18087','http://127.0.0.1:18128','https://web.ddli.cn'].includes(origin)
export const templatePaths=new Set(['/catalog/desktop-template','/itab/defaultNavConfig','/itab/defaultBaseConfig','/itab/defaultUnionConfig'])

// Resolve the selected document's saved mapping only at native activation.
// Never project a redirect back into Vue/nav storage or a Core document.
export function resolveSavedUnionUrl(item,union){
 let url=item?.url
 if(typeof url!=='string'||!/^https?:\/\//i.test(url)||!Array.isArray(union))return url
 for(const rule of union){
  if(!rule||typeof rule.key!=='string'||!url.includes(rule.key)||
     item.v&&item.v===rule.v||typeof rule.newUrl!=='string')continue
  let target;try{target=new URL(rule.newUrl)}catch{continue}
  if(!['http:','https:'].includes(target.protocol)||target.username||target.password)continue
  url=rule.newUrl
 }
 return url
}

const unionPatches=new Map([
 ['/chunks/index-C2B4qtgK.js','191df6933f8f6b88fbddd2530d093caae8cbd22813d87ce8772db4298bcdbe6f',
  't&&(t=t||[],t.forEach(e=>{l.value.forEach(t=>{let o=(t.children||[]).find(t=>t&&t.url&&t.url.includes(e.key));!o||o.v&&o.v===e.v||(o.url=e.newUrl)})}))','void t'],
 ['/chunks/urlTo-9yLCA_-L.js','ebcc1ac22f667d61e0277941f99cfc0b7a1bb6e05ffad7ad899f19f27e5ef2a8',
  'window.open(m.url,m.target||_)','window.open(window.__DDLI_DESKTOP_LINK_URL__(m),m.target||_)'],
 ['/chunks/homeIcon-vaGVGn6X.js','934add17a8b455a6b2a2fb561e7dbf4a0c2e7f19cc8a829dac20ad32d352d3cf',
  'window.open(c.url,"_blank")','window.open(window.__DDLI_DESKTOP_LINK_URL__(c),"_blank")'],
 ['/chunks/main-pR7HcDL9.js','59a001bf9dcb097fa6d5b87db090ff5616e832fede50cb77ddb0132ec0603123',
  'window.open(a.url,"_blank")','window.open(window.__DDLI_DESKTOP_LINK_URL__(a),"_blank")'],
 ['/chunks/IconFolderDialog-C08Zljex.js','fa770f4d0547c7c654b6d02b5100913795687d5c3ca2adb1475c9213dce56c5f',
  'window.open(o.url,"_blank")','window.open(window.__DDLI_DESKTOP_LINK_URL__(o),"_blank")'],
 ['/chunks/App-D2xRC84p.js','2eba5c260fca86ff07010ec0d9088c209c206196ab15bef96821f7d82075ec1a',
  'window.chrome.runtime.sendMessage({type:"openUrl",url:t.url,target:o})','window.chrome.runtime.sendMessage({type:"openUrl",url:window.__DDLI_DESKTOP_LINK_URL__(t),target:o})']
].map(([name,hash,before,after])=>[name,{hash,before,after}]))
export const templateUnionModules=new Set(unionPatches.keys())
export function templateUnionModule(name,source){
 const patch=unionPatches.get(name)
 if(!patch||createHash('sha256').update(source).digest('hex')!==patch.hash||
    source.split(patch.before).length!==2)throw Error('Original saved-union navigation contract changed')
 return source.replace(patch.before,patch.after)
}

export function templateRequestModule(source){
 if(createHash('sha256').update(source).digest('hex')!=='b45cce5acfa9043679b5b05280a96d6e577d953b31a198d0d7ca03288c513655')throw Error('Original template request module changed')
 const before='"get"==e.method&&(e.params={lang:"cn",...e.params}),e'
 if(source.split(before).length!==2)throw Error('Original template request signature changed')
 return source.replace(before,'"get"==e.method&&(e.params={lang:"cn",...e.params}),["/itab/defaultNavConfig","/itab/defaultBaseConfig","/itab/defaultUnionConfig"].includes("/"+e.url.replace(/^\\//,""))&&(e.params={...e.params,templateVersion:window.__DDLI_TEMPLATE_VERSION__}),"/itab/defaultUnionConfig"==="/"+e.url.replace(/^\\//,"")&&Object.hasOwn(window,"__DDLI_DESKTOP_UNION__")&&(e.adapter=async config=>({config,status:200,statusText:"OK",headers:{},data:{code:200,data:window.__DDLI_DESKTOP_UNION__}})),e')
}
export function templateSessionModule(source){
 const marker="  const API = '/dtab'"
 if(source.split(marker).length!==2)throw Error('Session default-template scope changed')
 const helper=`
  let __aitabTemplatePromise
  function __aitabPublishedTemplate() {
    if (!__aitabTemplatePromise) {
      const version=state.desktop?.templateVersion
      const query=/^[1-9]\\d{0,17}$/.test(String(version||''))?'?templateVersion='+version:''
      __aitabTemplatePromise=fetch('/catalog/desktop-template'+query,{credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)}).then(async response=>{
        if(!response.ok)throw Error('Published template unavailable')
        const body=await response.json(),s=body.data
        if(body.code!==200||!s||!/^[1-9]\\d{0,17}$/.test(s.version)||s.version!==body.templateVersion||!Array.isArray(s.navConfig)||!s.baseConfig||!Array.isArray(s.unionConfig))throw Error('Published template invalid')
        return s
      })
    }
    return __aitabTemplatePromise
  }
  async function __aitabDefaultSections(){const s=await __aitabPublishedTemplate();return{nav:{code:200,data:s.navConfig},base:{code:200,data:s.baseConfig}}}
`
 source=source.replace(marker,marker+helper)
 const pairs=[
  "const [nav, base] = await Promise.all([\n        fetch('/itab/defaultNavConfig?lang=cn&type=add', {cache:'no-store'}).then(r => r.json()),\n        fetch('/itab/defaultBaseConfig?lang=cn', {cache:'no-store'}).then(r => r.json())\n      ])",
  "const [nav, base] = await Promise.all([\n          fetch('/itab/defaultNavConfig?lang=cn&type=add', { cache: 'no-store' }).then(r => r.json()),\n          fetch('/itab/defaultBaseConfig?lang=cn', { cache: 'no-store' }).then(r => r.json())\n        ])"
 ]
 for(const p of pairs){if(source.split(p).length!==2)throw Error('Paired native default fetch changed');source=source.replace(p,'const {nav,base} = await __aitabDefaultSections()')}
 const boot='const prepared = beginSession().then(() => {\n    if (state.reloadScheduled || state.bootBlocked) return null'
 if(source.split(boot).length!==2)throw Error('Native identity gate changed')
 return source.replace(boot,`const prepared = beginSession().then(async () => {
    if (state.reloadScheduled || state.bootBlocked) return null
    let version,union
    if(state.authenticated&&state.desktop){
      // Private links belong to the document, not to today's publication.
      // A pre-version document without a union snapshot retains literal URLs.
      version=state.desktop.templateVersion||state.desktop.templateSections?.navConfig?.version
      union=Array.isArray(state.desktop.unionConfig)?state.desktop.unionConfig:[]
    }else{
      let saved;try{saved=JSON.parse(localStorage.getItem('dtab:guestTemplateSelection:v1')||'null')}catch{}
      if(saved&&Array.isArray(saved.unionConfig)){version=saved.navVersion;union=saved.unionConfig}
      else if(__aitabTemplatePromise||!localStorage.getItem('navConfig')){const template=await __aitabPublishedTemplate();version=template.version;union=template.unionConfig}
      else{union=[]} // custom guest of unknown lineage: no inferred version
    }
    if(/^[1-9]\\d{0,17}$/.test(String(version||'')))Object.defineProperty(window,'__DDLI_TEMPLATE_VERSION__',{value:version,writable:false,configurable:false})
    Object.defineProperty(window,'__DDLI_DESKTOP_UNION__',{value:union,writable:false,configurable:false})
    const resolveSavedUnionUrl=${resolveSavedUnionUrl.toString()}
    Object.defineProperty(window,'__DDLI_DESKTOP_LINK_URL__',{value:item=>resolveSavedUnionUrl(item,union),writable:false,configurable:false})`)
}
