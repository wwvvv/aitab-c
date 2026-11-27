import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { nativeBrowser } from '../../ddli-runtime/native-browser.mjs'

const origin = process.argv[2]
if (!['http://127.0.0.1:18138', 'https://web.ddli.cn'].includes(origin)) throw Error('Explicit DDLI origin required')
const out = fileURLToPath(new URL('../.artifacts/functional-repair-20261031/', import.meta.url))
await mkdir(out, { recursive: true })
const browser = await nativeBrowser()
const report = { origin, date: new Date().toISOString(), requests: [], errors: [], states: [] }
const label = origin.startsWith('http:') ? 'local' : 'cloud'
const deadline = setTimeout(() => { void browser.close().finally(() => process.exit(1)) }, 150000)
browser.listeners.push(event => {
  if (event.method === 'Network.responseReceived') {
    const r = event.params.response
    const u = new URL(r.url)
    if (u.origin === origin && !u.pathname.startsWith('/chunks/')) report.requests.push({ path: u.pathname, status: r.status })
  }
  if (event.method === 'Runtime.exceptionThrown') report.errors.push(event.params.exceptionDetails.text)
})
async function state(name) {
  const data = await browser.evaluate(`(()=>({text:document.body.innerText.slice(0,2500),inputs:[...document.querySelectorAll('input')].filter(e=>e.getClientRects().length).map(e=>({type:e.type,placeholder:e.placeholder})),buttons:[...document.querySelectorAll('button,a')].filter(e=>e.getClientRects().length).map(e=>e.innerText.trim()).filter(Boolean).slice(0,70)}))()`)
  report.states.push({ name, ...data })
}
try {
  await browser.navigate(origin)
  await browser.wait('document.querySelector("#app")?.children.length>0')
  await state('desktop')
  await browser.screenshot(out + label + '-desktop.png')
  await browser.click('.app-sidebar-avatar')
  await browser.wait('document.querySelector(".el-dialog,.d-dialog")')
  await state('login')
  await browser.screenshot(out + label + '-login.png')
} catch (error) {
  report.failure = error.message
} finally {
  clearTimeout(deadline)
  await browser.close()
  report.browserCleaned = true
  await writeFile(out + label + '-diagnosis.json', JSON.stringify(report, null, 2) + '\n')
}
console.log(JSON.stringify(report))
if (report.failure) process.exitCode = 1
