// The account owns file bytes. This browser owns display metadata and progress.
import { uploadPlatformFile } from '../../../../webos/ddli-lite/src/browser/platform-files.mjs'
import { DexieStorage } from './dexie'
import type { BookMeta, NewBookMeta, LibraryStorage } from './types'
import { ddliClient, ddliStorageName, trackDDLIWrite } from '../ddli/session'
import { toast } from '../services/toast'
import { t } from '../i18n'

const appId = 'lightread'
const projectId = 'books'
const types = { epub: 'application/epub+zip', txt: 'text/plain' } as const
interface RemoteBook {
  fileId: string
  contentType: string
  createdAt: string
  status: string
  liveReferences: number
}
interface BookReference {
  referenceId: string
  appId: string
  projectId: string
  purpose: string
  removedAt: string | null
}
const formatOf = (type: string) => type === types.epub ? 'epub' : type === types.txt ? 'txt' : undefined
export const cloudReadable = (format: string): format is keyof typeof types => format === 'epub' || format === 'txt'
const filePath = (id: string) => '/files/' + encodeURIComponent(id)

export class DDLIStorage extends DexieStorage {
  private listed: Set<string> | undefined
  constructor() { super(ddliStorageName('lightread')) }

  override async listBooks() {
    const query = new URLSearchParams({ appId, projectId })
    const { items } = await ddliClient.request<{ items: RemoteBook[] }>('/files?' + query)
    const remote = items.filter(row => row.status === 'ready' && row.liveReferences > 0 && formatOf(row.contentType))
    const account = await this.db.transaction('rw', this.db.books, async () => {
      const initialized: BookMeta[] = []
      for (const row of remote) {
        const prior = await super.getBook(row.fileId)
        if (prior) { initialized.push(prior); continue }
        const format = formatOf(row.contentType)!
        const title = `${format.toUpperCase()} · ${row.fileId.slice(0, 8)}`
        const meta: BookMeta = { id: row.fileId, format, title, author: '', fileName: `${title}.${format}`,
          tags: [], addedAt: Date.parse(row.createdAt), hasCover: false, storageLocation: 'account' }
        await this.db.books.add({ ...meta, ddliCloud: true, file: new ArrayBuffer(0) })
        initialized.push(meta)
      }
      return initialized
    })
    this.listed = new Set(remote.map(row => row.fileId))
    const local = (await super.listBooks()).filter(book => book.storageLocation !== 'account')
    return [...account, ...local.map(book => ({ ...book, storageLocation: 'local' as const }))]
  }

  override async getBook(id: string) {
    if (!this.listed) await this.listBooks()
    const book = await super.getBook(id)
    if (book?.storageLocation === 'account' && !this.listed?.has(id)) return undefined
    return book
  }

  override async addBook(meta: NewBookMeta, file: Blob, cover?: Blob) {
    if (!cloudReadable(meta.format) || meta.noSync || meta.storageLocation === 'local') {
      const id = await super.addBook({ ...meta, storageLocation: 'local' }, file, cover)
      toast(t(!cloudReadable(meta.format) ? 'ddli.localFormat' : 'ddli.localSaved'), 'info')
      return id
    }
    const image = cover?.size ? await cover.arrayBuffer() : undefined
    await ddliClient.session()
    const book = file.type === types[meta.format] ? file : file.slice(0, file.size, types[meta.format])
    const { fileId } = await uploadPlatformFile({ file: book, appId, projectId, referencePurpose: 'book', csrfToken: ddliClient.csrfToken })
    await ddliClient.session()
    await this.db.books.put({ ...meta, id: fileId, storageLocation: 'account', ddliCloud: true,
      noSync: false, file: new ArrayBuffer(0), hasCover: !!image, ...(image ? { cover: image } : {}) })
    this.listed?.add(fileId)
    return fileId
  }

  override async updateBook(id: string, patch: Partial<Omit<BookMeta, 'id'>>) {
    return trackDDLIWrite(this.saveLocal(id, patch))
  }

  private async saveLocal(id: string, patch: Partial<Omit<BookMeta, 'id'>>) {
    const row = await this.getBook(id)
    if (!row) return
    if (row.storageLocation === 'account' && patch.noSync) throw new Error(t('ddli.privateCloud'))
    await super.updateBook(id, { ...patch, storageLocation: row.storageLocation || 'local' })
  }

  override async getBookFile(id: string) {
    const row = await this.getBook(id)
    if (!row) throw Error('书籍不存在')
    if (row.storageLocation !== 'account') return super.getBookFile(id)
    const bytes = await ddliClient.request<ArrayBuffer>(filePath(id) + '/content', 'GET', undefined, true)
    return new Blob([bytes], { type: cloudReadable(row.format) ? types[row.format] : undefined })
  }

  override async deleteBook(id: string) {
    const row = await this.getBook(id)
    if (row?.storageLocation === 'account') {
      const { items } = await ddliClient.request<{ items: BookReference[] }>(filePath(id) + '/references')
      for (const ref of items) {
        if (ref.appId === appId && ref.projectId === projectId && ref.purpose === 'book' && !ref.removedAt) {
          await ddliClient.request('/files/references/' + encodeURIComponent(ref.referenceId), 'DELETE')
        }
      }
      this.listed?.delete(id)
    }
    await super.deleteBook(id)
  }
}

// Bind the local annotation and booklist methods to the same account as the book.
export async function createDDLIStorage(): Promise<LibraryStorage> {
  const identity = await ddliClient.session()
  const storage = identity.user ? new DDLIStorage() : new DexieStorage()
  return new Proxy(storage, {
    get(target, key) {
      const value = Reflect.get(target, key)
      if (typeof value !== 'function') return value
      return async (...args: unknown[]) => { await ddliClient.session(); return Reflect.apply(value, target, args) }
    },
  }) as LibraryStorage
}
