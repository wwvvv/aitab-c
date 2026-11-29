// Same-origin DDLI session. A running reader is bound to one identity until reload.
import { shallowRef } from 'vue'
export interface DDLIUser { userId: string; username: string }
export interface DDLIIdentity { user: DDLIUser | null; scope: string }
export const isDDLI = () => typeof location !== 'undefined' && location.pathname.startsWith('/lightread/')
export const DDLI_SCOPE_KEY = 'ddli-lightread-scope-v1'
export const ddliIdentity = shallowRef<DDLIIdentity | null>(null)
export const identityChanged = () => Object.assign(new Error('账号已变化，正在切换书架'), { code: 'DDLI_IDENTITY_CHANGED' })

export function createDDLIClient({ fetchImpl = globalThis.fetch, onChange = () => {}, onIdentity = (_: DDLIIdentity) => {}, offlineGuest = (): boolean => false } = {}) {
  let bound: DDLIIdentity | undefined, csrf = '', invalid = false
  let checking: Promise<DDLIIdentity> | null = null
  const changed = () => { if (!invalid) { invalid = true; csrf = ''; onChange() }; return identityChanged() }
  const session = (): Promise<DDLIIdentity> => {
    if (invalid) return Promise.reject(identityChanged())
    if (checking) return checking
    checking = (async () => {
      let next: DDLIIdentity, nextCsrf = ''
      if (offlineGuest() && (!bound || bound.scope === 'guest')) next = { user: null, scope: 'guest' }
      else {
        const response = await fetchImpl('/api/v1/auth/session', { credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000) })
        if (response.status === 401) next = { user: null, scope: 'guest' }
        else {
          const json = await response.json()
          const user = json.data?.user
          if (!response.ok || typeof user?.id !== 'string' || !user.id || typeof json.data?.csrfToken !== 'string' || !json.data.csrfToken) {
            throw new Error('登录状态读取失败，请联网重试')
          }
          next = { user: { userId: user.id, username: user.username }, scope: user.id }
          nextCsrf = json.data.csrfToken
        }
      }
      if (bound && bound.scope !== next.scope) throw changed()
      bound = next; csrf = nextCsrf; onIdentity(next); return next
    })().finally(() => { checking = null })
    return checking
  }
  async function request<T>(path: string, method = 'GET', body?: unknown, raw = false): Promise<T> {
    const identity = await session()
    if (!identity.user) throw new Error('请先在 AiTab 登录')
    const headers: Record<string, string> = { Accept: raw ? '*/*' : 'application/json' }
    if (method !== 'GET') headers['X-CSRF-Token'] = csrf
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    const response = await fetchImpl('/api/v1' + path, {
      method, headers, credentials: 'same-origin', cache: 'no-store', redirect: 'error',
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    if (invalid || response.status === 401) throw changed()
    if (response.status === 403) { await session(); throw new Error('会话校验失败，请刷新后重试') }
    if (raw && response.ok) { const bytes = await response.arrayBuffer(); await session(); return bytes as T }
    const json = await response.json()
    if (!response.ok) throw Object.assign(new Error(json.error?.message || '账号书架请求失败'), { status: response.status })
    if (method === 'GET') await session()
    return json.data as T
  }
  return { session, request, get scope() { return bound?.scope }, get invalid() { return invalid }, get csrfToken() { return invalid ? '' : csrf } }
}

export const ddliClient = createDDLIClient({
  onIdentity: value => {
    if (ddliIdentity.value?.scope !== value.scope) ddliIdentity.value = value
    try { localStorage.setItem(DDLI_SCOPE_KEY, value.scope) } catch { /* storage may be disabled */ }
  },
  onChange: () => { if (typeof window !== 'undefined') window.dispatchEvent(new Event('ddli-lightread-identity-changed')) },
  offlineGuest: () => {
    try { return typeof navigator !== 'undefined' && navigator.onLine === false && localStorage.getItem(DDLI_SCOPE_KEY) === 'guest' } catch { return false }
  },
})
export function ddliStorageName(base: string) {
  const scope = ddliIdentity.value?.scope
  return isDDLI() && scope && scope !== 'guest' ? 'ddli-' + base + '-' + encodeURIComponent(scope) : base
}
const writes = new Set<Promise<unknown>>()
export function trackDDLIWrite<T>(promise: Promise<T>): Promise<T> {
  writes.add(promise); promise.then(() => writes.delete(promise), () => writes.delete(promise)); return promise
}
export async function flushDDLIWrites() { while (writes.size) await Promise.all([...writes]) }
