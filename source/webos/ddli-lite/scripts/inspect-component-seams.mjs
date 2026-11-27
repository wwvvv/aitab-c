import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
const root = new URL('../.local/native/public/chunks/', import.meta.url)
for (const name of ['bar-DtAS4P0e.js','subscription-B_KTIULr.js','subscription-CInJJUTx.js','subscription-CrghaXZz.js','Content-BDk2uY3n.js']) {
  const source = await readFile(new URL(name, root), 'utf8')
  if (process.argv.includes('--poll-contract')) {
    if(name.startsWith('Content')) console.log(JSON.stringify(['await hl(t.id)','1===e.status','[1,2].includes(e.status)'].map(pattern=>{
      const at=source.indexOf(pattern);return {pattern,at,text:source.slice(Math.max(0,at-450),at+900)}
    })))
    continue
  }
  if (process.argv.includes('--content-tail')) {
    if(name.startsWith('Content')) console.log(JSON.stringify({menu:source.slice(257000,260200),history:source.slice(198500,199550)}))
    continue
  }
  const patterns = name.startsWith('Content') ? /\._id|\.canUse\(|getPage|下载历史|转换历史|currentTab:|name:"PDF转|title:"PDF|key:"pdf|M\(|M\.request|imageFormat|dpi:|pageRanges|layout:/g : name.startsWith('subscription-Cr') ? /getMemberShip|\.value\._id|立即|订阅|memberSubscribe/g : /\.value\._id/g
  console.log(JSON.stringify({name,sha256:createHash('sha256').update(source).digest('hex'),bytes:Buffer.byteLength(source),slices:[...source.matchAll(patterns)].slice(0,30).map(m=>({at:m.index,text:source.slice(Math.max(0,m.index-140),m.index+220)}))}))
}
