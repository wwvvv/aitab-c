// Bounded, dedicated Chromium process. Native actions use CDP pointer/keyboard
// input, never Vue methods, .click(), injected cookies or desktop storage writes.
import assert from 'node:assert/strict'
import {spawn,execFileSync} from 'node:child_process'
import {mkdtemp,mkdir,readdir,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {Script} from 'node:vm'
import {setTimeout as sleep} from 'node:timers/promises'
import {parseDevToolsPort,assertFetchDevToolsPort} from '../itab-probe/native-chrome-cdp.mjs'
export function validateBrowserRead(expression){new Script(expression)}
export const normalizeControlLabel=value=>String(value).replace(/\s+/g,'')
export const nativeProfileRoot=fileURLToPath(new URL('.artifacts/native-browser-profiles/',import.meta.url))
export async function nativeProfileInventory({includeLegacy=true}={}){
 const paths=[]
 for(const root of [nativeProfileRoot,...(includeLegacy?[tmpdir()]:[])]){let entries;try{entries=await readdir(root,{withFileTypes:true})}catch(e){if(e.code==='ENOENT')continue;throw e}for(const e of entries)if(e.isDirectory()&&e.name.startsWith('ddli-native-'))paths.push(path.resolve(root,e.name))}
 return paths.sort()
}
export async function nativeBrowser({width=1440,height=900,imageFixture,persistentTabs=false}={}) {
 // New profiles live in the ignored workspace, not the user's Temp/history.
 // A separately recorded old failed-profile cleanup stays an explicit debt.
 const parent=path.resolve(nativeProfileRoot);await mkdir(parent,{recursive:true});const profile=await mkdtemp(path.join(parent,'ddli-native-'))
 assert.equal(path.dirname(path.resolve(profile)),parent)
 if(imageFixture)assert.match(imageFixture.spki,/^[A-Za-z0-9+/]{43}=$/)
 const child=spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',['--headless=new','--disable-gpu','--no-first-run','--disable-extensions','--disable-sync','--disable-background-networking','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+profile,...(imageFixture?['--host-resolver-rules=MAP web.ddli.cn:443 127.0.0.1:18446','--ignore-certificate-errors-spki-list='+imageFixture.spki,'--no-proxy-server']:[]),'about:blank'],{windowsHide:true,stdio:'ignore'})
 let ws,seq=0,exited=false,currentTarget;child.on('exit',()=>{exited=true});const pending=new Map(),events=[],listeners=[],ownedTargets=new Set(),tabSockets=new Map()
 const rpc=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('Browser timeout: '+method))},25000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}))})
 async function close(){
  if(ws?.readyState===1){await Promise.race([rpc('Browser.close').catch(()=>{}),sleep(1500)]);ws.close()}
  for(const socket of tabSockets.values())socket.close();tabSockets.clear()
  for(let i=0;i<30&&!exited;i++)await sleep(100)
  if(!exited&&child.pid){try{execFileSync('taskkill',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'})}catch{await sleep(200);if(!exited)throw Error('Owned browser termination not confirmed')}await sleep(500)}
  for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('Browser closed'))}pending.clear()
  assert.equal(path.dirname(path.resolve(profile)),parent);assert.ok(path.basename(profile).startsWith('ddli-native-'))
  await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:200})
 }
 try {
  let port=0
  for(let i=0;i<150&&!port;i++){try{port=parseDevToolsPort(await readFile(path.join(profile,'DevToolsActivePort'),'utf8'))}catch{}if(!port)await sleep(100)}
  assertFetchDevToolsPort(port);assert.ok(port)
  const targets=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json(),target=targets.find(t=>t.type==='page');assert.ok(target)
  ownedTargets.add(target.id)
  async function selectTab(id){
   assert.ok(ownedTargets.has(id),'Only tabs owned by this temporary profile may be selected');assert.equal(pending.size,0,'Wait for outstanding page commands before selecting a tab')
   const t=(await(await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(t=>t.type==='page'&&t.id===id);assert.ok(t)
   if(persistentTabs&&tabSockets.has(id)){ws=tabSockets.get(id);assert.equal(ws.readyState,1,'Owned tab connection closed');currentTarget=id}
   else{
    if(ws&&!persistentTabs)ws.close();ws=new WebSocket(t.webSocketDebuggerUrl);await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=()=>reject(Error('Browser socket failed'))});currentTarget=id
    if(persistentTabs)tabSockets.set(id,ws)
    ws.onmessage=event=>{const m=JSON.parse(event.data);if(m.id){const p=pending.get(m.id);if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error('Browser command failed: '+m.error.code)):p.resolve(m.result)}}else if(!persistentTabs||currentTarget===id){if(m.method==='Runtime.exceptionThrown')events.push({type:'exception',message:m.params.exceptionDetails.text});if(m.method==='Network.responseReceived'){const u=new URL(m.params.response.url);if(u.hostname==='127.0.0.1')events.push({type:'response',path:u.pathname,status:m.params.response.status})}for(const fn of listeners)fn(m)}}
   }
   await rpc('Page.enable');await rpc('Runtime.enable');await rpc('Network.enable');await rpc('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await rpc('Page.bringToFront')
  }
  await selectTab(target.id)
  const newTab=async(url='about:blank')=>{assert.ok(url==='about:blank'||new URL(url).origin==='http://127.0.0.1:18087');const t=await rpc('Target.createTarget',{url});ownedTargets.add(t.targetId);await selectTab(t.targetId);return t.targetId}
  const evaluate=async expression=>{const r=await rpc('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error('Browser read failed');return r.result?.value}
  const wait=async(expression,ms=30000)=>{validateBrowserRead(expression);const end=Date.now()+ms;while(Date.now()<end){try{if(await evaluate(expression))return}catch{}await sleep(200)}throw Error('Native UI condition timed out')}
  const clickElement=async(expression,button='left',clickCount=1)=>{
   await evaluate(`(()=>{const e=${expression};if(e){const r=e.getBoundingClientRect();if(r.top<0||r.left<0||r.bottom>innerHeight||r.right>innerWidth)e.scrollIntoView({block:'nearest',inline:'nearest'})}})()`)
   const locate=()=>evaluate(`(()=>{const e=${expression};if(!e)return null;const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return r.width&&r.height?{x,y,hit:e.contains(document.elementFromPoint(x,y))}:null})()`)
   let p,last,stable=0
   for(let i=0;i<35;i++){p=await locate();if(p&&last&&p.hit&&Math.abs(p.x-last.x)<0.25&&Math.abs(p.y-last.y)<0.25)stable++;else stable=0;if(stable>=3)break;last=p;await sleep(100)}
   assert.ok(p&&stable>=3,'Native control absent, moving or covered');assert.ok(p.x>=0&&p.y>=0&&p.x<width&&p.y<height,'Native control outside viewport')
   await rpc('Input.dispatchMouseEvent',{type:'mouseMoved',x:p.x,y:p.y});await sleep(100)
   p=await locate();assert.ok(p?.hit,'Native control was covered before pointer input')
   await rpc('Input.dispatchMouseEvent',{type:'mousePressed',x:p.x,y:p.y,button,buttons:button==='right'?2:1,clickCount});await rpc('Input.dispatchMouseEvent',{type:'mouseReleased',x:p.x,y:p.y,button,buttons:0,clickCount})
  }
  const click=selector=>clickElement(`document.querySelector(${JSON.stringify(selector)})`)
  const doubleClick=selector=>clickElement(`document.querySelector(${JSON.stringify(selector)})`,'left',2)
  const contextClick=selector=>clickElement(`document.querySelector(${JSON.stringify(selector)})`,'right')
  const clickText=(text,selector='button,li,span')=>clickElement(`Array.from(document.querySelectorAll(${JSON.stringify(selector)})).find(e=>e.getClientRects().length&&e.innerText.replace(/\\s+/g,'')===${JSON.stringify(normalizeControlLabel(text))})`)
  const key=async(key,code=key,extra={})=>{await rpc('Input.dispatchKeyEvent',{type:'keyDown',key,code,...extra});await rpc('Input.dispatchKeyEvent',{type:'keyUp',key,code,...extra})}
  const type=async(selector,text)=>{await click(selector);await key('a','KeyA',{modifiers:2,windowsVirtualKeyCode:65});await rpc('Input.insertText',{text})}
  return {rpc,evaluate,wait,click,doubleClick,contextClick,clickText,key,type,events,listeners,close,newTab,selectTab,targetId:target.id,currentTarget:()=>currentTarget,viewport:{width,height},navigate:async url=>{await rpc('Page.navigate',{url});await wait('document.readyState==="complete"')},reload:async()=>{await rpc('Page.reload',{ignoreCache:true});await wait('document.readyState==="complete"')},screenshot:async file=>{const r=await rpc('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(file,Buffer.from(r.data,'base64'))}}
 }catch(error){try{await close()}catch(cleanupError){throw new AggregateError([error,cleanupError],'Native browser initialization and cleanup failed')}throw error}
}
