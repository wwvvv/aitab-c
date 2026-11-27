// Reading preferences are device-wide; external connections belong to one DDLI identity.
// Historical unscoped connections are retained locally, but never assigned to a new account.
export const CONNECTION_DEFAULTS = {
  aiProvider:'custom', aiBaseUrl:'', aiApiKey:'', aiModel:'',
  minimaxApiKey:'', doubaoApiKey:'', doubaoAppId:'',
  webdavUrl:'', webdavUser:'', webdavPass:'', webdavProvider:'',
  httpProxy:'', corsProxy:'',
}
const LEGACY_KEY = 'ddli-reading-unassigned-connections-v1'
export const connectionKey = (scope: string) => 'ddli-reading-connections-v1:' + encodeURIComponent(scope)
export function splitReadingSettings(value: Record<string, unknown>) {
  const preferences = {...value}
  const connections: Record<string,string> = {...CONNECTION_DEFAULTS}
  for (const key of Object.keys(CONNECTION_DEFAULTS)) {
    if (typeof value[key] === 'string') connections[key] = value[key] as string
    delete preferences[key]
  }
  return {preferences, connections}
}
export function loadReadingConnections(scope: string, store: Pick<Storage,'getItem'|'setItem'> = localStorage) {
  const raw = store.getItem('lightread-settings')
  if (raw) {
    try {
      const saved = JSON.parse(raw)
      const {preferences, connections} = splitReadingSettings(saved)
      if (Object.keys(CONNECTION_DEFAULTS).some(key => Object.hasOwn(saved,key))) {
        if (!store.getItem(LEGACY_KEY)) store.setItem(LEGACY_KEY,JSON.stringify(connections))
        store.setItem('lightread-settings',JSON.stringify(preferences))
      }
    } catch { /* Keep an unreadable historical record unchanged. */ }
  }
  try {
    const raw = JSON.parse(store.getItem(connectionKey(scope)) || '{}')
    const result = splitReadingSettings(raw).connections
    return result
  } catch { return {...CONNECTION_DEFAULTS} }
}
export function saveReadingSettings(value: Record<string,unknown>, scope: string, store: Pick<Storage,'setItem'> = localStorage) {
  const {preferences,connections}=splitReadingSettings(value)
  store.setItem('lightread-settings',JSON.stringify(preferences))
  store.setItem(connectionKey(scope),JSON.stringify(connections))
}
