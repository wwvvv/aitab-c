import { createHmac, timingSafeEqual } from 'node:crypto'
export { validApps, emptyApps } from '../../../itab-probe/native-apps-contract.mjs'

// Same bounds as the existing Gotab adapter; separate from framework CRUD.
export function validDesktop(doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc) || doc.schemaVersion !== 1 ||
      !Array.isArray(doc.navConfig) || doc.navConfig.length > 20 || !doc.baseConfig ||
      typeof doc.baseConfig !== 'object' || Array.isArray(doc.baseConfig)) return false
  for (const group of doc.navConfig) {
    if (!group || typeof group !== 'object' || Array.isArray(group) || typeof group.id !== 'string' ||
        !group.id || group.id.length > 120 || typeof group.name !== 'string' || group.name.length > 120 ||
        !Array.isArray(group.children) || group.children.length > 300) return false
  }
  let nodes = 0
  function walk(value, depth) {
    if (++nodes > 8000 || depth > 17) return false
    if (value === null || typeof value === 'boolean') return true
    if (typeof value === 'number') return Number.isFinite(value)
    if (typeof value === 'string') return value.length <= 12000
    if (Array.isArray(value)) return value.length <= 600 && value.every(item => walk(item, depth + 1))
    if (typeof value !== 'object') return false
    const keys = Object.keys(value)
    if (keys.length > 150 || keys.some(k => ['__proto__', 'constructor', 'prototype'].includes(k))) return false
    for (const key of keys) {
      if (['url', 'href', 'link'].includes(key.toLowerCase()) && typeof value[key] === 'string') {
        const url = value[key].trim()
        if (url && !['chrome://history/', 'chrome://extensions/'].includes(url) && !/^(?:https?:\/\/|aitab:\/\/)/i.test(url)) return false
      }
      if (!walk(value[key], depth + 1)) return false
    }
    return true
  }
  return walk(doc, 0)
}
export function csrfFor(token, secret) {
  return createHmac('sha256', secret).update('ddli-web-csrf-v1\0').update(token).digest('base64url')
}
export function validCSRF(sent, token, secret) {
  if (typeof sent !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(sent)) return false
  return timingSafeEqual(Buffer.from(sent), Buffer.from(csrfFor(token, secret)))
}
export function readCookie(headers, name = 'ddli_web_token') {
  const matches = (headers.get('cookie') || '').split(';').map(x => x.trim()).filter(x => x.startsWith(name + '='))
  if (matches.length !== 1) return ''
  const value = matches[0].slice(name.length + 1)
  return /^[A-Za-z0-9_.-]{20,8192}$/.test(value) ? value : ''
}
