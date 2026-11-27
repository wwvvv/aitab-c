// Host and account integration only; original reading UI stays intact.
import { watch, nextTick } from 'vue'
import type { Pinia } from 'pinia'
import { useSettings } from '../stores/settings'
import { useLibrary } from '../stores/library'
import { applyTheme, resolvedTheme } from '../services/appearance'
import { router } from '../router'
import { ddliClient, ddliIdentity, flushDDLIWrites } from './session'
import { toast } from '../services/toast'
import { t } from '../i18n'
import { loadReadingConnections } from './settings'
import './visual.css'

const THEME_KEY = 'ddli-lightread-theme-v1'
const SUMMARY_KEY = 'ddli-lightread-summary-v2'
const TOKENS = ['--bg','--card','--surface-2','--surface-3','--text','--text-2','--text-3','--border','--border-strong','--brand','--brand-hover','--brand-active','--brand-light','--on-brand','--alpha-bg','--radius-xs','--radius-sm','--radius','--radius-lg','--radius-xl']
interface HostTheme { mode: 'light' | 'dark'; system: boolean; tokens: Record<string,string> }
export function installDDLI(pinia: Pinia) {
  if (!location.pathname.startsWith('/lightread/')) return
  document.documentElement.classList.add('ddli-lightread')
  const visual = document.createElement('link')
  visual.rel = 'stylesheet'
  visual.href = '/ddli.cn/app-visual.css'
  document.head.appendChild(visual)
  const settings = useSettings(pinia), library = useLibrary(pinia)
  Object.assign(settings, loadReadingConnections(ddliIdentity.value?.scope || 'guest'))
  settings.usageStats = false
  settings.features.transfer = false
  document.title = '阅读'
  let switching = false
  const changeIdentity = () => {
    if (switching) return
    switching = true
    library.books = []; library.coverUrls = {}; library.loaded = false
    history.replaceState(null,'',location.pathname+'#/library')
    location.reload()
  }
  window.addEventListener('ddli-lightread-identity-changed',changeIdentity)
  const checkIdentity = () => { ddliClient.session().catch(error => { if (error.code === 'DDLI_IDENTITY_CHANGED') changeIdentity() }) }
  window.addEventListener('focus',checkIdentity)
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkIdentity()})
  window.addEventListener('storage',event=>{if(['token','userInfo','ddli-lightread-scope-v1'].includes(event.key||''))checkIdentity()})
  // An old view may finish a read timer while its account is changing. It must
  // neither write to the new account nor report that expected cancellation as a crash.
  window.addEventListener('unhandledrejection',event=>{if(event.reason?.code==='DDLI_IDENTITY_CHANGED'){event.preventDefault();changeIdentity()}})
  let theme: HostTheme | null = null
  const applyTokens = () => {
    if (!theme) return
    for (const key of TOKENS) {
      const value=theme.tokens[key], paletteMatches=theme.mode===resolvedTheme.value
      const permanent=key.startsWith('--radius')||key.startsWith('--brand')||key==='--on-brand'
      if(typeof value==='string'&&value.length<256&&(paletteMatches||permanent))document.documentElement.style.setProperty(key,value)
      else document.documentElement.style.removeProperty(key)
    }
    for (const [key, token] of [['--lr-host-page', '--ddli-app-page'], ['--lr-host-panel', '--card']] as const) {
      const value = theme.tokens[token]
      if (theme.mode === resolvedTheme.value && typeof value === 'string' && value.length < 256) document.documentElement.style.setProperty(key, value)
      else document.documentElement.style.removeProperty(key)
    }
  }
  const receive = (value: unknown) => {
    const valueTheme=value as HostTheme|null
    if(!valueTheme||!['light','dark'].includes(valueTheme.mode)||!valueTheme.tokens||typeof valueTheme.tokens!=='object')return
    theme=valueTheme
    settings.appearance=valueTheme.system?'system':valueTheme.mode
    applyTheme(valueTheme.system?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):valueTheme.mode)
    applyTokens()
  }
  const readTheme=()=>{try{receive(JSON.parse(localStorage.getItem(THEME_KEY)||'null'))}catch{}}
  readTheme();watch(resolvedTheme,applyTokens)
  window.addEventListener('storage',event=>{if(event.key===THEME_KEY)readTheme()})
  window.addEventListener('message',async event=>{
    if(event.origin!==location.origin||event.source!==window.parent)return
    if(event.data?.type==='ddli-lightread-theme'){receive(event.data.theme);return}
    if(event.data?.type==='ddli-lightread-check-session'){checkIdentity();return}
    if(event.data?.type==='ddli-lightread-close'&&typeof event.data.requestId==='string'){
      let saved=false
      try{
        await router.replace('/library')
        await nextTick()
        await flushDDLIWrites()
        saved=true
      }catch(error){if((error as {code?:string})?.code!=='DDLI_IDENTITY_CHANGED')toast(t('ddli.saveError'),'error')}
      window.parent.postMessage({type:'ddli-lightread-flushed',requestId:event.data.requestId,saved},location.origin)
    }
  })
  if(window.parent!==window)window.parent.postMessage({type:'ddli-lightread-ready'},location.origin)
  const publish=()=>{
    if(!library.loaded||switching)return
    const scope=ddliIdentity.value?.scope||'guest'
    const sorted=[...library.books].sort((a,b)=>(b.lastReadAt||0)-(a.lastReadAt||0))
    const book=sorted[0]
    const recentBooks=sorted.slice(0,3).map(b=>({
      id:b.id,title:b.title,author:b.author||'',format:b.format,
      progress:b.progress||0,lastReadAt:b.lastReadAt||0
    }))
    const summary=book?{
      scope,id:book.id,title:book.title,author:book.author||'',format:book.format,
      progress:book.progress||0,lastReadAt:book.lastReadAt||0,readingSeconds:book.readingSeconds||0,
      localOnly:book.noSync===true,count:library.books.length,recentBooks
    }:{scope,count:0,recentBooks:[]}
    try{localStorage.setItem(SUMMARY_KEY+':'+scope,JSON.stringify(summary))}catch{}
    if(window.parent!==window)window.parent.postMessage({type:'ddli-lightread-summary',summary},location.origin)
  }
  watch(()=>[library.loaded,...library.books.map(b=>[b.id,b.title,b.author,b.format,b.progress,b.lastReadAt,b.readingSeconds])],publish,{deep:true})
  const params=new URL(location.href).searchParams
  const resume=params.get('resume')==='1'
  const targetBookId=params.get('bookId')||''
  // Direct book/PWA links need the same library state as the desktop card.
  router.isReady().then(async()=>{
    await library.refresh()
    const target=targetBookId?library.books.find(b=>b.id===targetBookId):null
    const book=target||([...library.books].filter(b=>b.lastReadAt).sort((a,b)=>(b.lastReadAt||0)-(a.lastReadAt||0))[0])
    if((target||(resume&&book))&&book&&router.currentRoute.value.path==='/library'){
      await router.replace((book.format==='pdf'?'/read-paper/':book.format==='djvu'?'/read-djvu/':'/read/')+book.id)
    }
  }).catch(error=>{if(error.code!=='DDLI_IDENTITY_CHANGED')toast(error.message,'error')})
}
