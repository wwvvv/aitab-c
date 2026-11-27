import assert from 'node:assert/strict'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { nativeBrowser } from '../../ddli-runtime/native-browser.mjs'

// Dedicated local demonstration account, never copied into the report or logs.
const credentials = JSON.parse(await readFile(new URL('../.env.account.local', import.meta.url), 'utf8'))
assert.equal(credentials.url, 'http://127.0.0.1:18138')
const out = fileURLToPath(new URL('../.artifacts/functional-repair-20261031/', import.meta.url))
await mkdir(out, { recursive: true })
const browser = await nativeBrowser()
const report = { date: new Date().toISOString(), origin: credentials.url, checks: [], requests: [], errors: [] }
const deadline = setTimeout(() => { void browser.close().finally(() => process.exit(1)) }, 120000)
browser.listeners.push(event => {
  if (event.method === 'Network.responseReceived') {
    const r = event.params.response, u = new URL(r.url)
    if (u.origin === credentials.url && u.pathname.startsWith('/dtab/')) report.requests.push({ path: u.pathname, status: r.status })
  }
  if (event.method === 'Runtime.exceptionThrown') report.errors.push(event.params.exceptionDetails.text)
})
try {
  await browser.navigate(credentials.url)
  await browser.wait('window.__DTAB_SESSION_UI__ && document.querySelector(".app-sidebar-avatar")')
  report.step = 'dismiss-first-run-overlay'
  await browser.key('Escape')
  await browser.key('Escape')
  report.step = 'open-login'
  report.controls = await browser.evaluate('([...document.querySelectorAll(".app-sidebar-avatar")].map(e=>{const r=e.getBoundingClientRect(),h=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {rect:{x:r.x,y:r.y,width:r.width,height:r.height},html:e.outerHTML.slice(0,600),hit:h?.outerHTML.slice(0,200)}}))')
  await browser.click('.app-sidebar-avatar p')
  await browser.wait('document.querySelector("[data-dtab-username]") && document.querySelector("[data-dtab-password]")')
  await browser.type('[data-dtab-username]', credentials.username)
  await browser.type('[data-dtab-password]', credentials.password)
  await browser.clickText('立即登录', 'button')
  await browser.wait('window.__DTAB_SESSION_UI__?.status().loggedIn === true', 30000)
  report.checks.push('login-authenticated')
  await browser.wait('document.querySelector(".app-sidebar-avatar")?.innerText.includes("local-demo")', 30000)
  report.checks.push('identity-rendered')
  await browser.reload()
  await browser.wait('window.__DTAB_SESSION_UI__?.status().loggedIn === true', 30000)
  report.checks.push('cookie-restored-after-refresh')
  report.state = await browser.evaluate('(()=>{const s=window.__DTAB_SESSION_UI__.status();return {authenticated:s.loggedIn,blocked:s.blocked,avatar:document.querySelector(".app-sidebar-avatar")?.innerText}})()')
  await browser.screenshot(out + 'login-authenticated.png')
} catch (error) {
  report.failure = error.message
  report.state = await browser.evaluate('({session:window.__DTAB_SESSION_UI__?.status().loggedIn,avatar:document.querySelector(".app-sidebar-avatar")?.outerHTML.slice(0,900),inputs:[...document.querySelectorAll("input")].map(e=>({type:e.type,placeholder:e.placeholder}))})').catch(() => null)
} finally {
  clearTimeout(deadline)
  await browser.close()
  report.browserCleaned = true
  await writeFile(out + 'login-diagnosis.json', JSON.stringify(report, null, 2) + '\n')
}
console.log(JSON.stringify(report))
if (report.failure) process.exitCode = 1
