import {createRequire} from 'node:module';
import {writeFile} from 'node:fs/promises';
const {chromium}=createRequire(new URL('../source/admin/package.json',import.meta.url))('playwright');
const label=process.argv[2];if(!/^[a-z0-9-]+$/.test(label||''))throw Error('measurement label required');
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
 const context=await browser.newContext({viewport:{width:1440,height:900},deviceScaleFactor:1});
 const page=await context.newPage();await page.addInitScript(()=>{performance.setResourceTimingBufferSize(5000);window.__paint=0;new PerformanceObserver(list=>{for(const e of list.getEntries())window.__paint=e.startTime}).observe({type:'largest-contentful-paint',buffered:true});window.__long=[];new PerformanceObserver(list=>window.__long.push(...list.getEntries().map(e=>e.startTime+e.duration))).observe({type:'longtask',buffered:true})});
 const result=[];
 for(const cache of ['cold','warm']){
  await page.goto('http://localhost:19442/',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.querySelector('#app button, #app [role=button], #app .icon-item'));
  const ready=await page.evaluate(()=>performance.now());await page.waitForTimeout(2500);
  const timing=await page.evaluate(ready=>({lcp:window.__paint,interactive:Math.max(ready,...window.__long.filter(end=>end<=ready+500)),resources:[...performance.getEntriesByType('navigation'),...performance.getEntriesByType('resource')].filter(e=>e.name.startsWith('http')).map(e=>({url:e.name,encoded:e.encodedBodySize,decoded:e.decodedBodySize,transfer:e.transferSize,start:e.startTime,end:e.responseEnd}))}),ready);
  result.push({cache,...timing});console.log(cache,timing.resources.length,timing.lcp,timing.interactive);
 }
 await writeFile(`runtime/frontend-slim-${label}.json`,JSON.stringify(result));
}finally{await browser.close()}
