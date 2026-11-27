/** Desktop-independent native notes/todos. No vendor credentials or metadata. */
export const APPS_LIMIT = 500000
export const emptyApps = () => ({schemaVersion: 1, notes: [], todo: [], todoFolder: [{id: 'in-plan', name: '待办事项'}]})
export const cloneApps = value => JSON.parse(JSON.stringify(value))
const object = value => value && typeof value === 'object' && !Array.isArray(value)
const id = value => typeof value === 'string' && value.length > 0 && value.length <= 120
const text = (value, limit) => typeof value === 'string' && value.length <= limit
const time = value => Number.isFinite(value) && value >= 0

export function validApps(value) {
  if (!object(value) || value.schemaVersion !== 1 ||
      Object.keys(value).some(key => !['schemaVersion', 'notes', 'todo', 'todoFolder'].includes(key))) return false
  if (!['notes', 'todo', 'todoFolder'].every(key => Array.isArray(value[key])) ||
      value.notes.length > 600 || value.todo.length > 600 || value.todoFolder.length > 200) return false
  const unique = rows => new Set(rows.map(row => String(row?.id))).size === rows.length
  if (![value.notes, value.todo, value.todoFolder].every(unique)) return false
  for (const row of value.notes) {
    if (!object(row) || !id(row.id) || !text(row.title, 512) || !text(row.content, 120000) ||
        ['__itabNotesMeta__', '__aitabNotesMeta__'].includes(row.id) || row._meta === 'sync' || row.deleted ||
        typeof row.fixed !== 'boolean' || !time(row.ct) || !time(row.ut)) return false
  }
  const folders = new Set(value.todoFolder.map(row => row.id))
  for (const row of value.todoFolder) {
    if (!object(row) || !id(row.id) || ['in-all', 'in-today', 'in-week'].includes(row.id) || !text(row.name, 120)) return false
  }
  for (const row of value.todo) {
    if (!object(row) || !id(row.id) || !text(row.content, 120000) ||
        !text(row.folderId, 120) || (row.folderId && !folders.has(row.folderId)) ||
        typeof row.done !== 'boolean' || !time(row.ct) || !time(row.ut) || !text(row.color, 120) ||
        !text(row.expire, 10) || (row.expire && !/^\d{4}-\d{2}-\d{2}$/.test(row.expire))) return false
  }
  let nodes = 0
  const tree = (v, depth = 0) => {
    if (++nodes > 15000 || depth > 12) return false
    if (v === null || typeof v === 'boolean') return true
    if (typeof v === 'number') return Number.isFinite(v)
    if (typeof v === 'string') return v.length <= 120000
    if (Array.isArray(v)) return v.length <= 600 && v.every(x => tree(x, depth + 1))
    return object(v) && Object.keys(v).length <= 40 && Object.keys(v).every(k =>
      !['__proto__', 'constructor', 'prototype'].includes(k) && tree(v[k], depth + 1))
  }
  try { return tree(value) && new TextEncoder().encode(JSON.stringify(value)).length <= APPS_LIMIT }
  catch { return false }
}

// Native records may use numeric legacy IDs. Preserve all other original fields.
export function nativeApps(notes, todo, folders) {
  const value = cloneApps({schemaVersion: 1, notes, todo, todoFolder: folders})
  for (const rows of [value.notes, value.todo, value.todoFolder]) for (const row of rows) row.id = String(row.id)
  for (const row of value.todo) row.folderId = String(row.folderId ?? '')
  if (!validApps(value)) throw Error('便签或待办数据超出同步格式，请先下载本地副本')
  return value
}

const ordered = value => Array.isArray(value) ? value.map(ordered) : object(value)
  ? Object.fromEntries(Object.keys(value).sort().map(k => [k, ordered(value[k])])) : value
export const sameApps = (a, b) => JSON.stringify(ordered(a)) === JSON.stringify(ordered(b))
/** Upgrade an identity-owned pre-sync cache without reintroducing the help seed. */
export async function mergeInitialApps(local, remote) {
  const cached = cloneApps(local)
  const keep = []
  for (const row of cached.notes) {
    let unmodified = false
    if (row.id === '1' && (row.title === 'iTab操作小技巧' || row.title === 'DTab操作小技巧') && !row.fixed &&
        row.ct === 1634357234543 && row.ut === 1634357234543) {
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(row.content))
      unmodified = [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('') ===
        'be573b71d88999d285cd2fc1a330541176f20cf67688c2bdf242f32a367876f3'
    }
    if (!unmodified) keep.push(row)
  }
  cached.notes = keep
  return mergeApps(emptyApps(), cached, remote)
}
const copyId = row => {
  let h = 2166136261
  for (const char of JSON.stringify(ordered(row))) h = Math.imul(h ^ char.charCodeAt(0), 16777619) >>> 0
  return String(row.id).slice(0, 90) + '-dtab-copy-' + h.toString(16).padStart(8, '0')
}

/** Three-way record merge: both edits survive; deletion never discards an edit. */
export function mergeApps(base, local, remote) {
  if (![base, local, remote].every(validApps)) throw Error('同步合并数据格式异常')
  let conflicts = 0
  const remap = new Map(), taskOrigins = new Map()
  function rows(key) {
    const b = new Map(base[key].map(r => [r.id, r]))
    const l = new Map(local[key].map(r => [r.id, r]))
    const r = new Map(remote[key].map(r => [r.id, r]))
    const result = new Map()
    for (const keyId of new Set([...r.keys(), ...l.keys(), ...b.keys()])) {
      const before = b.get(keyId), left = l.get(keyId), right = r.get(keyId)
      const put = row => { if (row) result.set(row.id, cloneApps(row)) }
      if (sameApps(left, before)) put(right)
      else if (sameApps(right, before) || sameApps(left, right)) {
        put(left); if (key === 'todo' && left && !sameApps(left, right)) taskOrigins.set(left.id, left)
      }
      else {
        conflicts++
        put(right)
        if (left) {
          const copy = {...cloneApps(left), id: copyId(left)}
          const field = key === 'notes' ? 'title' : key === 'todoFolder' ? 'name' : 'content'
          copy[field] = ('副本: ' + copy[field]).slice(0, key === 'notes' ? 512 : key === 'todoFolder' ? 120 : 120000)
          const prefix = copy.id
          let suffix = 0
          while ([r.get(copy.id), l.get(copy.id), result.get(copy.id)].some(existing => existing && !sameApps(existing, copy)))
            copy.id = prefix + '-' + (++suffix)
          if (key === 'todoFolder') remap.set(left.id, copy.id)
          if (key === 'todo') taskOrigins.set(copy.id, left)
          put(copy)
        }
      }
    }
    return [...result.values()]
  }
  const todoFolder = rows('todoFolder'), notes = rows('notes'), todo = rows('todo')
  for (const row of todo) {
    const original = taskOrigins.get(row.id)
    if (original && remap.has(original.folderId))
      row.folderId = remap.get(original.folderId)
    // A concurrent folder delete must not leave an edited task inaccessible.
    if (row.folderId && !todoFolder.some(f => f.id === row.folderId)) {
      const folder = local.todoFolder.find(f => f.id === row.folderId) || base.todoFolder.find(f => f.id === row.folderId)
      if (folder) todoFolder.push(cloneApps(folder)); else row.folderId = ''
    }
  }
  const apps = {schemaVersion: 1, notes, todo, todoFolder}
  if (!validApps(apps)) throw Error('同步合并超出容量，请下载本地副本后整理')
  return {apps, conflicts}
}
