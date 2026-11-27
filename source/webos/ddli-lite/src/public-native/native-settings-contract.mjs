/** Exact native settings boundaries; never modifies the supplied files. */
import {createHash} from 'node:crypto'

export const SETTINGS_MODULES = new Map([
  ['/chunks/index-Cr3juvx-.js', {
    sha256: '5d98814d6452d828b28fe6f89d761aadb8a3049c5fd5dfae95182adb06ec596c',
    changes: [
      ['name:"备份与恢复",p:"数据保存至云端，享受多设备同步"', 'name:"备份与恢复",p:"图标与设置备份、身份隔离恢复"'],
      ['r.userInfo._id?', '(window.__DTAB_SESSION_UI__?window.__DTAB_SESSION_UI__.status().loggedIn:r.userInfo._id)?'],
      ['l({type:"update"}).then(t=>{let e=c.split(".").join("");i.isNewVersion=t.data&&t.data>e})',
        'l({type:"update"}).then(t=>{let e=c.split(".").join("");i.isNewVersion=t.data&&t.data>e}).catch(async()=>{i.isNewVersion=!1;(await import("./vendor-element-plus-CRt18gND.js")).j.warning("版本检查暂未完成")})']
    ]
  }],
  ['/chunks/search-SQmPP6kd.js', {
    sha256: '8565e380ada8313cdfc25983ec5f12582b630cd8c88d5d41ded530b6001dd079',
    changes: [
      ['async function C(e){await r(e);',
        'async function C(e){if(window.__DTAB_LOCAL_COMPAT__?.enabled){(await import("./vendor-element-plus-CRt18gND.js")).j.info("全局页签搜索属于扩展功能，当前网页使用页面内搜索");return}await r(e);']
    ]
  }],
  ['/chunks/index-CxrWClTo.js', {
    sha256: 'af13df6c1e3e73b230d5dae7aea1aea1c56cea35d47ce2cbc99aaa3e170796da',
    changes: [
      // The shipped empty-keyword recommendation alias is the first eight
      // published Core rows. Keep the original cache and literal-name branch;
      // do not expand Core's strict query surface with ranking metadata.
      ['M({...a,source:"itab",size:8})',
        'M(a.top?{source:"itab",size:8}:{...a,source:"itab",size:8})']
    ]
  }]
])

export function adaptedNativeSettings(path, source) {
  const contract = SETTINGS_MODULES.get(path)
  if (!contract || createHash('sha256').update(source).digest('hex') !== contract.sha256)
    throw Error('Original iTab settings module changed')
  for (const [before, after] of contract.changes) {
    if (source.split(before).length !== 2) throw Error('Original iTab settings signature changed')
    source = source.replace(before, after)
  }
  return source
}

export function nativeVersionQuery(params) {
  const selected = new URLSearchParams()
  const lang = params.get('lang'), type = params.get('type')
  if (lang && /^(?:cn|en)$/.test(lang)) selected.set('lang', lang)
  if (type === 'update') selected.set('type', type)
  return selected.toString()
}

export function validNativeVersion(json) {
  return json?.code === 200 && Number.isSafeInteger(json.data) && json.data >= 1000 && json.data < 100_000_000
}
