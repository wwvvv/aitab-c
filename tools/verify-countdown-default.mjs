// Isolated guest browser only; never modifies an authenticated user's desktop.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const require=createRequire(new URL('../source/admin/package.json',import.meta.url));
const {chromium}=require('playwright');
const origin=process.env.AITAB_WORKERS_ORIGIN||'http://127.0.0.1:18187';
assert.ok(['127.0.0.1','localhost'].includes(new URL(origin).hostname),'Local verification only');
const browser=await chromium.launch({channel:'chrome',headless:true});
try {
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  await page.goto(origin);
  await page.getByRole('button',{name:'设置',exact:true}).waitFor();
  await page.locator('.countdown-wrap').waitFor();
  await page.evaluate(async()=>{
    const nav=(await import('/chunks/stocksCache-Bg9B71aN.js')).b();
    const remove=rows=>rows.filter(row=>row.component!=='countdown').map(row=>({...row,...(Array.isArray(row.children)?{children:remove(row.children)}:{})}));
    nav.value=remove(nav.value);
  });
  await page.locator('.countdown-wrap').waitFor({state:'hidden'});
  await page.locator('.home-menu-item').first().waitFor({state:'attached'});
  await page.mouse.click(1380,850,{button:'right'});
  await page.locator('.home-menu-item').filter({hasText:'添加图标'}).click();
  const dialog=page.locator('.d-dialog');
  await dialog.getByText('下班倒计时',{exact:true}).click();
  await dialog.getByRole('button',{name:'添加 下班倒计时',exact:true}).click();
  await dialog.getByRole('button',{name:'打开 下班倒计时',exact:true}).waitFor();
  await dialog.locator('.close-window').click();
  await dialog.waitFor({state:'hidden'});
  const countdown=page.locator('.countdown-wrap');
  await countdown.waitFor();
  const background=await countdown.evaluate(element=>({color:getComputedStyle(element).backgroundColor,image:getComputedStyle(element).backgroundImage}));
  assert.equal(background.color,'rgb(255, 255, 255)');
  assert.equal(background.image,'none');
  const rows=await page.evaluate(async()=>{
    const result=[];
    function visit(rows){for(const row of rows){if(row.component==='countdown')result.push(row);if(row.children)visit(row.children);}}
    visit((await import('/chunks/stocksCache-Bg9B71aN.js')).b().value);
    return result;
  });
  assert.equal(rows.length,1);
  assert.equal(rows[0].config.bgColor,'#ffffff');
  assert.equal(rows[0].config.textColor,'#666666');
  await mkdir(new URL('../artifacts/account-sync-proof/',import.meta.url),{recursive:true});
  await countdown.screenshot({path:fileURLToPath(new URL('../artifacts/account-sync-proof/countdown-default.png',import.meta.url))});
  console.log(JSON.stringify({passed:true,scenario:'new countdown from application center',background}));
} finally {await browser.close();}
