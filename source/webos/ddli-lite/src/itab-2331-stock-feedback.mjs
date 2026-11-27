const viewPath='/chunks/Content-CWfyPAqd.js'
export const stockFeedbackChunkPaths=Object.freeze([viewPath])

export function ddliStockNumber(value){
  return value!==null&&value!==undefined&&!(typeof value==='string'&&!value.trim())&&
    (typeof value==='number'||typeof value==='string')&&Number.isFinite(Number(value))
}
export function ddliStockFixed(value){
  return ddliStockNumber(value)?Number(value).toFixed(2):'—'
}
export function ddliStockPercent(value,text){
  return ddliStockNumber(value)?text+'%':'—'
}
export function ddliStockTickerRow(secid,rows,name){
  const row=rows.get(secid)
  return {secid,name:name(secid,row?.f14),price:row?.f2,pct:row?.f3}
}
export function ddliStockWatchlistRow(stock,previous){
  const code=stock.f12??stock.Code
  const market=stock.f13??stock.MktNum
  return {...stock,f12:code,f13:market,f14:stock.f14||stock.Name||previous?.f14||previous?.Name||String(code??''),f2:undefined,f3:undefined,f4:undefined}
}

function replaceOnce(source,before,after){
  if(source.split(before).length!==2)throw Error('ITAB_STOCK_FEEDBACK_SEAM_CHANGED')
  return source.replace(before,after)
}

// Keep the original providers and UI, but never coerce an absent quote into zero.
export function adaptStockFeedbackChunk(path,bytes){
  let source=bytes.toString()
  if(path===viewPath){
    source=replaceOnce(source,
      'function N(e){const t=Number(e);return Number.isFinite(t)?t.toFixed(2):"-"}function L(e){const t=Number(e);return Number.isFinite(t)?t.toFixed(2):"-"}',
      'function N(e){return ddliStockFixed(e)}function L(e){return ddliStockFixed(e)}')
    source=replaceOnce(source,
      'const s=l.get(e)||a[t];return s?{secid:e,name:bt(e,s.f14),price:s.f2,pct:s.f3}:null',
      'return ddliStockTickerRow(e,l,bt)')
    source=replaceOnce(source,'z(j(L(t.pct))+"% ",1)','z(ddliStockPercent(t.pct,L(t.pct))+" ",1)')
    source=replaceOnce(source,'z(" "+j(e.f3)+"%",1)','z(" "+ddliStockPercent(e.f3,j(e.f3)),1)')
    source=replaceOnce(source,'m("span",la,j(e.f2),1)','m("span",la,ddliStockNumber(e.f2)?j(e.f2):"—",1)')
    source=replaceOnce(source,'j((null==(d=we.activeData)?void 0:d.f4)??"-")','ddliStockNumber(null==(d=we.activeData)?void 0:d.f4)?j(d.f4):"—"')
    source=replaceOnce(source,'z(" "+j(null==(N=we.activeData)?void 0:N.f3)+"% ",1)','z(" "+ddliStockPercent(null==(N=we.activeData)?void 0:N.f3,j(null==N?void 0:N.f3))+" ",1)')
    source=replaceOnce(source,'j((null==(r=we.activeData)?void 0:r.f2)??"-")','ddliStockNumber(null==(r=we.activeData)?void 0:r.f2)?j(r.f2):"—"')
    source=replaceOnce(source,'return t?{...t,SecurityType:e.SecurityType??e.securityType,SecurityTypeName:e.SecurityTypeName||ie(t)}:null','return t?{...t,SecurityType:e.SecurityType??e.securityType,SecurityTypeName:e.SecurityTypeName||ie(t)}:ddliStockWatchlistRow(e,we.selfStockData.find(t=>pe(t)===pe(e)))')
    source=[ddliStockNumber,ddliStockFixed,ddliStockPercent,ddliStockTickerRow,ddliStockWatchlistRow].map(fn=>fn.toString()).join(';')+';'+source
  }else throw Error('ITAB_STOCK_FEEDBACK_PATH')
  return Buffer.from(source)
}
