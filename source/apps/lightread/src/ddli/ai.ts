import { shallowRef, watch } from 'vue'
import { ddliClient, ddliIdentity, identityChanged, isDDLI } from './session'
import type { AiMessage } from '../services/ai'
import { t } from '../i18n'

export interface DDLIStatus { enabled: boolean; reason?: string }
export const ddliAiStatus = shallowRef<DDLIStatus | null>(null)
export const ddliAiLoading = shallowRef(false)

export function ddliAiUnavailableKey() {
  return ddliAiStatus.value?.reason === 'AI_APP_NOT_ENABLED' ? 'ddli.aiAppNotEnabled' : 'ddli.aiUnavailable'
}

let generation = 0
let conversation = isDDLI() ? crypto.randomUUID() : ''
let statusRequest = 0
const active = new Set<AbortController>()

function invalidate() {
  generation++
  statusRequest++
  conversation = crypto.randomUUID()
  ddliAiStatus.value = null
  ddliAiLoading.value = false
  for (const controller of active) controller.abort()
  active.clear()
}
function current(scope: string, version: number) {
  return generation === version && !ddliClient.invalid && ddliIdentity.value?.scope === scope
}

export async function loadDDLIStatus() {
  if (!isDDLI()) return
  const version = generation
  const request = ++statusRequest
  const scope = ddliIdentity.value?.scope
  if (!scope || !ddliIdentity.value?.user) { ddliAiStatus.value = null; return }
  ddliAiLoading.value = true
  try {
    const identity = await ddliClient.session()
    if (!identity.user || !current(scope, version) || !ddliClient.csrfToken) return
    const response = await fetch('/ddli-ai/v1/status', {
      credentials: 'same-origin', cache: 'no-store', redirect: 'error',
      headers: { 'X-Dtab-Client': 'newtab-v1', 'X-Dtab-CSRF': ddliClient.csrfToken, 'X-DDLI-Component': 'reader', 'X-DDLI-Conversation-Id': conversation },
    })
    const json = await response.json()
    if (!current(scope, version) || request !== statusRequest) return
    ddliAiStatus.value = response.ok && json.code === 200 && typeof json.data?.enabled === 'boolean' ? json.data : null
  } catch {
    if (current(scope, version) && request === statusRequest) ddliAiStatus.value = null
  } finally {
    if (current(scope, version) && request === statusRequest) ddliAiLoading.value = false
  }
}

if (isDDLI()) {
  watch(() => ddliIdentity.value?.scope, () => { invalidate(); void loadDDLIStatus() }, { immediate: true, flush: 'sync' })
  window.addEventListener('ddli-lightread-identity-changed', invalidate)
}

export async function openDDLIChat(messages: AiMessage[], signal?: AbortSignal) {
  const scope = ddliIdentity.value?.scope
  const version = generation
  await loadDDLIStatus()
  if (!scope || !ddliIdentity.value?.user || !ddliAiStatus.value?.enabled) throw new Error(t(ddliAiUnavailableKey()))
  const controller = new AbortController()
  const abort = () => controller.abort()
  active.add(controller)
  if (signal?.aborted) controller.abort()
  else signal?.addEventListener('abort', abort, { once: true })
  const cleanup = () => {
    active.delete(controller)
    signal?.removeEventListener('abort', abort)
  }
  const assertCurrent = () => {
    if (!current(scope, version)) throw identityChanged()
    if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError')
  }
  try {
    await ddliClient.session()
    assertCurrent()
    const csrf = ddliClient.csrfToken
    if (!csrf) throw new Error('AiTab session is unavailable')
    const response = await fetch('/ddli-ai/v1/chat/completions', {
      method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: controller.signal,
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream, application/json', 'X-Dtab-Client': 'newtab-v1', 'X-Dtab-CSRF': csrf, 'X-DDLI-Component': 'reader', 'X-DDLI-Conversation-Id': conversation },
      body: JSON.stringify({ model: 'ddli', messages, stream: true, temperature: 0.6, requestId: crypto.randomUUID() }),
    })
    assertCurrent()
    return { response, assertCurrent, cleanup, abort }
  } catch (error) {
    cleanup()
    throw error
  }
}
