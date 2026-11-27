// An isolated guest desktop: no cookies or storage from a user's browser.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(new URL('../source/admin/package.json',import.meta.url));
const {chromium}=require('playwright');
const origin=process.env.AITAB_WORKERS_ORIGIN||'http://127.0.0.1:18187';
assert.ok(['127.0.0.1','localhost'].includes(new URL(origin).hostname));
const browser=await chromium.launch({channel:'chrome',headless:true});
try {
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 await page.goto(origin);
 await page.getByRole('button',{name:'设置',exact:true}).waitFor();
 const lock=page.locator('.home-menu-item i[title$="自由布局"]');
 const menu=async()=>{await lock.waitFor({state:'attached'});await page.mouse.click(1380,850,{button:'right'});await lock.waitFor();return lock.getAttribute('title');};
 const positions=()=>page.evaluate(async()=>{
  const nav=(await import('/chunks/stocksCache-Bg9B71aN.js')).b();
  // The serializer fills the redundant position string on reload. Compare the
  // actual coordinates at every column count, plus tile sizes and ordering.
  const collect=rows=>rows.flatMap(row=>[[row.id,row.pos?.cols,row.pos?.w,row.pos?.h],...collect(row.children||[])]);
  return collect(nav.value);
 });
 const initial=await menu(),before=await positions();
 assert.ok(['开启自由布局','关闭自由布局'].includes(initial));
 await page.locator('.home-menu-item:has(i[title$="自由布局"])').click({position:{x:10,y:10}});
 await page.getByText(initial==='开启自由布局'?'已开启自由布局':'已关闭自由布局',{exact:true}).waitFor();
 const toggled=await menu();assert.notEqual(toggled,initial);
 await page.reload();await page.getByRole('button',{name:'设置',exact:true}).waitFor();assert.equal(await menu(),toggled);
 await lock.click();assert.equal(await menu(),initial);assert.deepEqual(await positions(),before);
 console.log('Layout row toggled, survived reload, and the lock restored the initial mode without moving icons.');
} finally {await browser.close();}
