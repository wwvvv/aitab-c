import assert from 'node:assert/strict'
import { mkdir, writeFile, readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { createRequire } from 'node:module'
import { nativeBrowser } from '../../ddli-runtime/native-browser.mjs'

// Only disposable fixture credentials and synthetic files enter this runner.
export async function verifyFunctionalBrowser({origin,username,password,output,readPersistedSubscriptions}) {
  assert.equal(origin,'http://127.0.0.1:18139')
  assert.equal(typeof readPersistedSubscriptions,'function')
  const require=createRequire(new URL('../tools/pdf-engine/package.json',import.meta.url))
  const {PDFDocument,StandardFonts}=require('pdf-lib'), JSZip=require('jszip')
  const out=path.resolve(output), downloads=path.join(out,'downloads')
  await mkdir(out,{recursive:false})
  await mkdir(downloads,{recursive:false})
  const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica)
  pdf.addPage([320,240]).drawText('DDLI synthetic browser alpha',{x:20,y:120,size:16,font})
  pdf.addPage([320,240]).drawText('DDLI synthetic browser bravo',{x:20,y:120,size:16,font})
  const input=path.join(out,'synthetic-browser.pdf');await writeFile(input,await pdf.save())
  const report={date:new Date().toISOString(),origin,checks:[],requests:[],errors:[],profilesCleaned:0}
  let browser=await nativeBrowser(),timer
  const methods=new Map()
  const listen=event=>{
    if(event.method==='Network.requestWillBeSent')methods.set(event.params.requestId,event.params.request.method)
    if(event.method==='Network.responseReceived'){
      const url=new URL(event.params.response.url)
      if(url.origin===origin && (url.pathname.startsWith('/dtab/') || url.pathname.startsWith('/api/') || event.params.response.status>=400)) report.requests.push({path:url.pathname,status:event.params.response.status,method:methods.get(event.params.requestId)})
    }
    if(event.method==='Runtime.exceptionThrown') {
      const detail=event.params.exceptionDetails
      report.errors.push({text:detail.text,description:detail.exception?.description?.slice(0,500),
        frames:detail.stackTrace?.callFrames?.slice(0,4).map(({functionName,url,lineNumber})=>({functionName,url,lineNumber}))})
    }
  }
  browser.listeners.push(listen)
  const selectFile=async file=>{
    const {root}=await browser.rpc('DOM.getDocument',{depth:0})
    const {nodeId}=await browser.rpc('DOM.querySelector',{nodeId:root.nodeId,selector:'input[type=file]'})
    assert.ok(nodeId,'Native file input present')
    await browser.rpc('DOM.setFileInputFiles',{nodeId,files:[file]})
  }
  const clickButton=async labels=>{
    await browser.wait('[...document.querySelectorAll("button")].some(e=>e.getBoundingClientRect().height>0 && '+JSON.stringify(labels)+'.includes(e.innerText.trim()))',10000)
    const existing=await browser.evaluate('[...document.querySelectorAll("button")].filter(e=>e.getBoundingClientRect().height>0).map(e=>e.innerText.trim())')
    const label=labels.find(value=>existing.includes(value))
    assert.ok(label,'Expected native action button: '+JSON.stringify(existing))
    await browser.clickText(label,'button')
  }
  const dismissOnboarding=async()=>{
    const visible='[...document.querySelectorAll(".el-overlay")].some(e=>e.getBoundingClientRect().height>0 && e.innerText.includes("立即开启"))'
    if(await browser.evaluate(visible)) {
      const previous=report.step;report.step='dismiss-onboarding'
      await browser.click('.el-overlay:not([style*="display: none"]) [aria-label="Monica 悬浮头像"] .el-dialog__header > div.cursor-pointer')
      await browser.wait('!('+visible+')')
      report.step=previous
    }
  }
  const withOnboarding=async action=>{
    await dismissOnboarding()
    try {await action()}
    catch(error) {
      const onboarding=await browser.evaluate('[...document.querySelectorAll(".el-overlay")].some(e=>e.getBoundingClientRect().height>0 && e.innerText.includes("立即开启"))')
      if(!onboarding)throw error
      await dismissOnboarding();await action()
    }
  }
  const realLogin=async()=>{
    await browser.navigate(origin)
    await browser.wait('window.__DTAB_SESSION_UI__ && document.querySelector(".app-sidebar-avatar")')
    await withOnboarding(()=>browser.click('.app-sidebar-avatar'))
    await browser.wait('document.querySelector("[data-dtab-username]")')
    await browser.type('[data-dtab-username]',username);await browser.type('[data-dtab-password]',password)
    await browser.clickText('立即登录','button')
    await browser.wait('window.__DTAB_SESSION_UI__?.status().loggedIn === true && !window.__DTAB_SESSION_UI__?.status().hydrating',30000)
    await browser.wait('document.querySelector(".app-sidebar-avatar")?.innerText.includes('+JSON.stringify(username)+')',30000)
  }
  const flow=async()=>{
    await browser.rpc('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads,eventsEnabled:true})
    report.step='open-login'
    await realLogin()
    assert.ok(report.requests.some(r=>r.path==='/dtab/auth/login'&&r.status===200))
    report.checks.push('real-password-form-and-visible-account')
    await browser.reload()
    await browser.wait('window.__DTAB_SESSION_UI__?.status().loggedIn === true && !window.__DTAB_SESSION_UI__?.status().hydrating',30000)
    await browser.wait('document.querySelector(".app-sidebar-avatar")?.innerText.includes('+JSON.stringify(username)+')')
    report.checks.push('cookie-and-account-restored-on-refresh')
    report.step='open-native-pdf'
    await withOnboarding(()=>browser.click('section.app-item .pdf-bg'))
    await browser.wait('document.querySelector("input[type=file]")',15000)
    assert.equal(await browser.evaluate('document.querySelectorAll(".pdf-convert-tab[aria-disabled=true]").length'),6)
    report.checks.push('unsupported-tools-visibly-disabled')
    report.step='upload-and-convert'
    await selectFile(input)
    await clickButton(['开始转换','立即转换','转换'])
    await browser.wait('[...document.querySelectorAll("button")].some(e=>e.getBoundingClientRect().height>0 && /下载/.test(e.innerText))',60000)
    assert.ok(report.requests.some(r=>r.path==='/dtab/components/pdf/pdfConversion'&&r.status===200))
    await clickButton(['下载文件','立即下载','下载'])
    let downloaded
    const deadline=Date.now()+20000
    while(Date.now()<deadline){
      downloaded=(await readdir(downloads)).find(name=>name.endsWith('.docx'))
      if(downloaded)break
      await new Promise(resolve=>setTimeout(resolve,100))
    }
    assert.ok(downloaded,'Native download completed')
    const zip=await JSZip.loadAsync(await readFile(path.join(downloads,downloaded)))
    const document=await zip.file('word/document.xml').async('string')
    assert.ok(document.includes('DDLI synthetic browser alpha'));assert.ok(document.includes('DDLI synthetic browser bravo'))
    report.checks.push('native-pdf-upload-poll-and-real-docx-download')
    await browser.clickText('历史记录')
    await browser.wait('document.body.innerText.includes("仅保留15分钟")')
    report.checks.push('account-scoped-conversion-history-visible')
    await browser.screenshot(path.join(out,'pdf-history.png'))
    report.step='subscribe-hot-search'
    await browser.reload()
    await browser.wait('window.__DTAB_SESSION_UI__?.status().loggedIn === true && !window.__DTAB_SESSION_UI__?.status().hydrating',30000)
    const topSearch='window.__DTAB_SESSION_UI__.desktopSnapshot().desktop.baseConfig.topSearch.map(({id,name})=>({id,name}))'
    report.subscriptionsBefore=await browser.evaluate(topSearch)
    const revision=await browser.evaluate('window.__DTAB_SESSION_UI__.status().revision')
    assert.ok(report.subscriptionsBefore.length>0 && report.subscriptionsBefore.length<5)
    await withOnboarding(()=>browser.doubleClick('.topsearch-icon-top'))
    await clickButton(['管理订阅'])
    await browser.wait('document.querySelector(".ts-manage-panel.open button.ts-sub-btn[title=订阅]")')
    await browser.click('.ts-manage-panel.open button.ts-sub-btn[title=订阅]')
    await browser.wait('('+topSearch+').length === '+(report.subscriptionsBefore.length+1))
    await browser.wait('window.__DTAB_SESSION_UI__.status().revision > '+revision+' && !window.__DTAB_SESSION_UI__.status().saving',30000)
    assert.ok(report.requests.some(r=>r.path==='/dtab/desktop'&&r.method==='PUT'&&r.status===200))
    report.subscriptionsAfter=await browser.evaluate(topSearch)
    const saveDeadline=Date.now()+30000
    do {
      report.persistedSubscriptionsBeforeClose=await readPersistedSubscriptions()
      if(JSON.stringify(report.persistedSubscriptionsBeforeClose)===JSON.stringify(report.subscriptionsAfter))break
      await new Promise(resolve=>setTimeout(resolve,200))
    }while(Date.now()<saveDeadline)
    assert.deepEqual(report.persistedSubscriptionsBeforeClose,report.subscriptionsAfter,'Subscription is committed before closing the browser')
    report.checks.push('native-subscribe-click-and-automatic-desktop-save')
    await browser.screenshot(path.join(out,'hot-search-subscriptions.png'))
    report.step='restore-in-clean-browser'
    await browser.close();report.profilesCleaned++
    browser=await nativeBrowser();methods.clear();browser.listeners.push(listen)
    await browser.navigate(origin)
    await browser.wait('window.__DTAB_SESSION_UI__ && !window.__DTAB_SESSION_UI__.status().hydrating')
    assert.equal(await browser.evaluate('window.__DTAB_SESSION_UI__.status().loggedIn'),false,'Fresh profile starts without account cookies')
    await realLogin()
    assert.deepEqual(await browser.evaluate(topSearch),report.subscriptionsAfter)
    report.checks.push('hot-search-subscriptions-restored-after-clean-profile-login')
    report.step='verified'
    assert.equal(report.errors.length,0,'No runtime exceptions')
  }
  try{
    await Promise.race([flow(),new Promise((_,reject)=>{timer=setTimeout(()=>{void browser.close();reject(Error('Bounded browser scenario timed out'))},240000)})])
    report.passed=true
  }catch(error){
    report.passed=false;report.failure=error.message
    report.ui=await browser.evaluate('({account:document.querySelector(".app-sidebar-avatar")?.innerText,session:window.__DTAB_SESSION_UI__?.status(),buttons:[...document.querySelectorAll("button")].filter(e=>e.getBoundingClientRect().height>0).map(e=>e.innerText.trim()),dialogs:[...document.querySelectorAll("[role=dialog]")].filter(e=>e.getBoundingClientRect().height>0).map(e=>({label:e.getAttribute("aria-label"),html:e.outerHTML.slice(0,1700)}))})').catch(()=>null)
    await browser.screenshot(path.join(out,'failure.png')).catch(()=>{})
  }finally{
    clearTimeout(timer);await browser.close();report.profilesCleaned++;report.browserCleaned=true
    await writeFile(path.join(out,'browser-verification.json'),JSON.stringify(report,null,2)+'\n')
  }
  if(!report.passed)throw Error('Isolated browser verification failed: '+report.failure)
  return report
}
