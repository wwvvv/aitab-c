// Account books use the existing DDLI API. Covers, notes and booklists remain
// local, in an account-specific Dexie database. Guest data never enters this adapter.
import { DexieStorage } from './dexie'
import type { BookMeta, NewBookMeta, LibraryStorage } from './types'
import { ddliClient, ddliStorageName, trackDDLIWrite } from '../ddli/session'
import { toast } from '../services/toast'
import { t } from '../i18n'

interface RemoteBook {
  id: string; title: string; author: string; format: 'epub' | 'txt'; size: number
  createdAt: string; lastReadAt?: string | null
  progress: { location?: string; percentage?: number; lightread?: Partial<BookMeta> }
}
export const cloudReadable = (format: string) => format === 'epub' || format === 'txt'
export function remoteBookMeta(row: RemoteBook, cached?: BookMeta): BookMeta {
  const saved = row.progress.lightread || {}
  // Legacy TXT used character offsets; use its fraction, not a false EPUB CFI.
  const legacyLocation = row.format === 'epub' && row.progress.location?.startsWith('epubcfi(') ? row.progress.location : undefined
  return {
    ...cached, ...saved, id: row.id, title: row.title, author: row.author, format: row.format,
    fileName: saved.fileName || cached?.fileName || row.title + '.' + row.format,
    tags: saved.tags || cached?.tags || [], addedAt: saved.addedAt || Date.parse(row.createdAt),
    location: saved.location ?? legacyLocation,
    progress: saved.progress ?? row.progress.percentage ?? 0,
    lastReadAt: row.lastReadAt ? Date.parse(row.lastReadAt) : undefined,
    hasCover: cached ? cached.hasCover : row.format === 'epub', noSync: false, storageLocation:'account',
  }
}
const META_KEYS = ['title','author','fileName','description','language','tags','addedAt','lastReadAt','location','progress','source','readingSeconds','pinnedAt','kind'] as const
function remotePatch(patch: Partial<BookMeta>) {
  return Object.fromEntries(META_KEYS.filter(key => patch[key] !== undefined).map(key => {
    let value = patch[key]
    const bounds: Record<string, number> = { title:200,author:160,fileName:256,description:4096,language:80,source:200 }
    if (typeof value === 'string' && bounds[key]) value = value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,' ').slice(0,bounds[key])
    return [key, value]
  }))
}

export class DDLIStorage extends DexieStorage {
  private queues = new Map<string, Promise<void>>()
  private loaded = false
  constructor() { super(ddliStorageName('lightread')) }
  private async remember(row: RemoteBook, file?: Blob, cover?: Blob) {
    const prior = await this.db.books.get(row.id)
    const meta = remoteBookMeta(row, prior)
    await this.db.books.put({ ...prior, ...meta, ddliCloud:true,
      file: file ? await file.arrayBuffer() : prior?.file || new ArrayBuffer(0),
      ...(cover?.size ? { cover:await cover.arrayBuffer(), hasCover:true } : {}),
    })
    return meta
  }
  override async listBooks() {
    const { books } = await ddliClient.request<{books: RemoteBook[]}>('')
    const ids = new Set(books.map(b => b.id))
    const cached = await this.db.books.toArray()
    for (const row of cached) if (row.ddliCloud && !ids.has(row.id)) await super.deleteBook(row.id)
    const remote = await Promise.all(books.map(row => this.remember(row)))
    this.loaded = true
    return [...remote, ...cached.filter(b => !b.ddliCloud).map(({file: _file, cover: _cover, ...meta}) => ({...meta, storageLocation:'local' as const}))]
  }
  override async getBook(id: string) {
    await ddliClient.session()
    if (!this.loaded) await this.listBooks()
    const row=await super.getBook(id)
    return row ? {...row, storageLocation:row.storageLocation || 'local'} : row
  }
  override async addBook(meta: NewBookMeta, file: Blob, cover?: Blob) {
    await ddliClient.session()
    if (!cloudReadable(meta.format) || meta.noSync || meta.storageLocation === 'local') {
      const id = await super.addBook({ ...meta, storageLocation:'local' }, file, cover)
      toast(t(!cloudReadable(meta.format) ? 'ddli.localFormat' : 'ddli.localSaved'), 'info'); return id
    }
    const form = new FormData()
    form.set('file', new File([file], 'book.' + meta.format, {type:file.type}))
    form.set('title', meta.title.replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,200)); form.set('author', meta.author.replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,160))
    const imported = await ddliClient.request<{book: RemoteBook; duplicate: boolean}>('', 'POST', form)
    let row = imported.book
    if (!imported.duplicate) row = (await ddliClient.request<{book: RemoteBook}>('/'+row.id+'/lightread', 'PUT', remotePatch(meta))).book
    else toast(t('ddli.duplicate'), 'info')
    await this.remember(row, file, cover)
    return row.id
  }
  override async updateBook(id: string, patch: Partial<Omit<BookMeta, 'id'>>) {
    const previous = this.queues.get(id) || Promise.resolve()
    const current = previous.catch(() => {}).then(async () => {
      await ddliClient.session()
      const row = await this.db.books.get(id)
      if (!row) return
      if (!row.ddliCloud) {
        await super.updateBook(id, {...patch, storageLocation:'local'}); return
      }
      if (patch.noSync === true) throw new Error(t('ddli.privateCloud'))
      const value = remotePatch(patch)
      if (Object.keys(value).length) {
        const result = await ddliClient.request<{book: RemoteBook}>('/'+id+'/lightread', 'PUT', value)
        await this.remember(result.book)
      }
    })
    this.queues.set(id,current)
    current.then(()=>{if(this.queues.get(id)===current)this.queues.delete(id)},()=>{if(this.queues.get(id)===current)this.queues.delete(id)})
    return trackDDLIWrite(current)
  }
  override async getBookFile(id: string) {
    await ddliClient.session()
    const row = await this.db.books.get(id)
    if (!row?.ddliCloud) return super.getBookFile(id)
    if (row.file.byteLength) return new Blob([row.file])
    const bytes = await ddliClient.request<ArrayBuffer>('/'+id+'/file', 'GET', undefined, true)
    await this.db.books.update(id,{file:bytes}); return new Blob([bytes])
  }
  override async deleteBook(id: string) {
    await (this.queues.get(id) || Promise.resolve()).catch(()=>{})
    await ddliClient.session()
    const row = await this.db.books.get(id)
    if (row?.ddliCloud) await ddliClient.request('/'+id,'DELETE')
    await super.deleteBook(id)
  }
}

// Also bind the local annotation/source methods to this reader's identity.
export async function createDDLIStorage(): Promise<LibraryStorage> {
  const identity = await ddliClient.session()
  const storage = identity.user ? new DDLIStorage() : new DexieStorage()
  return new Proxy(storage, {
    get(target, key) {
      const value = Reflect.get(target,key)
      if (typeof value !== 'function') return value
      return async (...args: unknown[]) => { await ddliClient.session(); return Reflect.apply(value,target,args) }
    },
  }) as LibraryStorage
}
