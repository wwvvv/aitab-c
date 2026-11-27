<script setup lang="ts">
import { adaptGalleryPhotos, createGalleryApi, galleryThumbnail } from '~/utils/aitab-gallery.mjs'
import { en, zh_cn, zh_tw } from '@nuxt/ui/locale'

const colorMode = useColorMode()
const { locale, setLocale } = useI18n()
const uiLocale = computed(() => locale.value === 'en' ? en : locale.value.startsWith('zh-Hant') ? zh_tw : zh_cn)
const photos = ref<any[]>([])
const albums = ref<any[]>([])
const config = ref<any>(null)
const status = ref<'idle' | 'pending' | 'success' | 'error'>('idle')
const total = ref(0)
const page = ref(0)
const loadingMore = ref(false)
const checking = ref(false)
const invalid = ref(false)
const error = ref('')
const view = ref<'photos' | 'albums' | 'manage'>('photos')
const albumId = ref('')
const favorite = ref(false)
const search = ref('')
const sort = ref('newest')
const selected = ref<string[]>([])
const viewerOpen = ref(false)
const viewerIndex = ref(0)
watch(viewerOpen, open => {
  if (window.parent !== window) window.parent.postMessage({ type: 'aitab-album-preview', open }, location.origin)
}, { flush: 'sync' })
const busy = ref(false)
let requestVersion = 0
let epoch = 0
const progress = ref('')
const dialog = ref<'createAlbum' | 'renameAlbum' | 'removeAlbum' | 'renamePhoto' | 'deletePhotos' | null>(null)
const moveTarget = ref('')
let focusTimer: ReturnType<typeof setTimeout> | undefined
const dialogId = ref('')
const dialogName = ref('')
const dialogTitle = computed(() => ({
  createAlbum: '新建相册', renameAlbum: '重命名相册', removeAlbum: '删除相册',
  renamePhoto: '重命名照片', deletePhotos: '删除照片',
}[dialog.value || 'createAlbum']))
const isNameDialog = computed(() => dialog.value === 'createAlbum' || dialog.value === 'renameAlbum' || dialog.value === 'renamePhoto')
function clearGallery() {
  requestVersion++; photos.value = []; albums.value = []; total.value = 0; page.value = 0
  selected.value = []; viewerOpen.value = false; viewerIndex.value = 0; albumId.value = ''
  favorite.value = false; search.value = ''; sort.value = 'newest'; view.value = 'photos'
  dialog.value = null; dialogId.value = ''; dialogName.value = ''; moveTarget.value = ''; progress.value = ''
  status.value = 'idle'
}
const api = createGalleryApi(() => {
  invalid.value = true; epoch++; clearGallery(); config.value = null
  error.value = '账号状态已变化，请重新打开相册'
})
const hasMore = computed(() => photos.value.length < total.value)
const adaptedPhotos = computed(() => adaptGalleryPhotos(photos.value))
const albumName = computed(() => albums.value.find(a => a.id === albumId.value)?.name || '')
const params = (p: number) => ({ page: String(p), pageSize: '50', q: search.value, albumId: albumId.value, favorite: favorite.value ? '1' : '0', sort: sort.value })
async function reload() {
  if (invalid.value || !config.value?.enabled) return
  const version = ++requestVersion, current = epoch
  status.value = 'pending'; error.value = ''; selected.value = []; viewerOpen.value = false
  try {
    const result = await api.photos(params(1))
    if (version !== requestVersion || current !== epoch) return
    photos.value = result.items; total.value = result.total; page.value = result.page; status.value = 'success'
  } catch (e: any) { if (version === requestVersion && current === epoch) { photos.value = []; total.value = 0; status.value = 'error'; error.value = e.message; if (e.status === 403) void checkIdentity() } }
}
async function refreshAlbums() {
  if (invalid.value || !config.value?.enabled) return
  const current = epoch
  const result = await api.albums()
  if (current === epoch && !invalid.value && config.value?.enabled) albums.value = result.items
}
async function refresh() {
  const current = epoch
  await refreshAlbums()
  if (current === epoch && !invalid.value && config.value?.enabled) await reload()
}
async function loadMore() {
  if (busy.value || checking.value || invalid.value || loadingMore.value || !hasMore.value) return
  const version = requestVersion, current = epoch; loadingMore.value = true
  try { const result = await api.photos(params(page.value + 1)); if (version === requestVersion && current === epoch) { photos.value.push(...result.items); page.value = result.page; total.value = result.total } }
  catch (e: any) { if (version === requestVersion && current === epoch) { error.value = e.message; if (e.status === 403) void checkIdentity() } }
  finally { loadingMore.value = false }
}
async function run(action: (current: number) => Promise<void>) {
  if (busy.value || checking.value || invalid.value || !config.value?.enabled) return
  busy.value = true; error.value = ''; progress.value = ''
  const current = epoch
  let failure = ''
  try { await action(current) } catch (e: any) { failure = e.message; if (e.status === 403) void checkIdentity() }
  try { if (!invalid.value && !checking.value && config.value?.enabled) await refresh() } catch (e: any) { if (!failure) failure = e.message; if (e.status === 403) void checkIdentity() }
  if (current === epoch && !invalid.value && failure) error.value = failure
  progress.value = ''
  busy.value = false
}
function openDialog(kind: typeof dialog.value, id = '') {
  if (busy.value || checking.value || invalid.value) return
  dialogId.value = id
  dialogName.value = kind === 'renameAlbum' ? albums.value.find(a => a.id === id)?.name || '' : kind === 'renamePhoto' ? photos.value.find(p => p.id === id)?.name || '' : ''
  dialog.value = kind
}
function createAlbum() { openDialog('createAlbum') }
function renameAlbum(id: string) { openDialog('renameAlbum', id) }
function removeAlbum(id: string) { openDialog('removeAlbum', id) }
function renamePhoto(id: string) { openDialog('renamePhoto', id) }
function selectAlbum(id: string) { if (busy.value || checking.value) return; albumId.value = id; favorite.value = false; view.value = 'photos'; void reload() }
function changeView(next: 'photos' | 'albums' | 'manage') { if (busy.value || checking.value) return; view.value = next; selected.value = []; viewerOpen.value = false }
function toggle(id: string) { if (!busy.value && !checking.value) selected.value = selected.value.includes(id) ? selected.value.filter(x => x !== id) : [...selected.value, id] }
function movePhotos(value: string) { moveTarget.value = ''; if (value) void perform('album', { albumId: value === '__none' ? null : value }) }
async function perform(action: string, extra: Record<string, any> = {}) {
  if (!selected.value.length || busy.value || checking.value) return
  const ids = [...selected.value]
  await run(async current => {
    const failures: string[] = []; let succeeded = 0
    for (let i = 0; i < ids.length && current === epoch; i += 50) {
      const batch = ids.slice(i, i + 50)
      progress.value = `处理中 ${i}/${ids.length}`
      try {
        const result = await api.actions({ ids: batch, action, ...extra })
        succeeded += result.succeeded.length
        failures.push(...result.failed.map((item: any) => item.message))
      } catch (e: any) {
        if (current !== epoch || e.status === 403) throw e
        failures.push(...batch.map(() => e.message))
      }
    }
    if (failures.length) throw new Error(`成功 ${succeeded}，失败 ${failures.length}：${[...new Set(failures)].join('；')}`)
  })
}
function submitDialog() {
  if (busy.value || checking.value || !dialog.value) return
  const kind = dialog.value, id = dialogId.value, name = dialogName.value.trim()
  if (isNameDialog.value && !name) return
  dialog.value = null; dialogName.value = ''; dialogId.value = ''
  if (kind === 'deletePhotos') { void perform('delete'); return }
  void run(async () => {
    if (kind === 'createAlbum') await api.createAlbum(name)
    else if (kind === 'renameAlbum') await api.renameAlbum(id, name)
    else if (kind === 'renamePhoto') await api.renamePhoto(id, name)
    else if (kind === 'removeAlbum') { await api.deleteAlbum(id); if (albumId.value === id) albumId.value = '' }
  })
}
async function upload(event: Event) {
  const input = event.target as HTMLInputElement; const files = Array.from(input.files || []); input.value = ''
  if (!files.length || busy.value || checking.value || !config.value?.uploadsEnabled) return
  await run(async current => {
    const failures: string[] = []; let succeeded = 0
    for (let i = 0; i < files.length && current === epoch; i++) {
      const file = files[i]!
      progress.value = `上传中 ${i}/${files.length}`
      try {
        if (!config.value?.formats?.includes(file.type) || !['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) throw new Error('不支持此图片格式')
        if (file.size > config.value.maxFileBytes) throw new Error('图片超过大小限制')
        const thumbnail = await galleryThumbnail(file)
        if (current !== epoch || !config.value?.uploadsEnabled) break
        await api.upload(file, thumbnail, albumId.value || undefined)
        succeeded++
      } catch (e: any) {
        if (current !== epoch || e.status === 403) throw e
        failures.push(`${file.name}：${e.message}`)
      }
    }
    if (failures.length) throw new Error(`上传成功 ${succeeded}，失败 ${failures.length}：${failures.join('；')}`)
  })
}
async function checkIdentity() {
  if (invalid.value || checking.value) return
  checking.value = true
  const current = ++epoch
  requestVersion++
  try {
    await api.session()
    if (current !== epoch) return
    const next = await api.config()
    if (current !== epoch) return
    config.value = next
    if (!next.enabled) { clearGallery(); error.value = '相册未启用' }
    else { error.value = ''; await refresh() }
  } catch (e: any) {
    if (current === epoch && !invalid.value) {
      api.dispose(); invalid.value = true; epoch++; clearGallery(); config.value = null; error.value = e.message
    }
  } finally { checking.value = false }
}
function onMessage(event: MessageEvent) {
  if (window.parent === window || event.source !== window.parent || event.origin !== location.origin) return
  const data = event.data
  if (data?.type === 'aitab-album-identity-check') { void checkIdentity(); return }
  if (data?.type !== 'aitab-album-system') return
  if (data.theme === 'dark' || data.theme === 'light') colorMode.preference = data.theme
  if (typeof data.accent === 'string' && CSS.supports('color', data.accent)) document.documentElement.style.setProperty('--ui-primary', data.accent)
  const locales: Record<string, string> = { 'zh-CN': 'zh-Hans', 'zh-TW': 'zh-Hant-TW', en: 'en' }
  if (locales[data.locale]) void setLocale(locales[data.locale] as any)
}
function onFocus() {
  clearTimeout(focusTimer)
  focusTimer = setTimeout(() => { if (!busy.value) void checkIdentity() }, 0)
}
function onVisibility() {
  if (document.visibilityState === 'visible') onFocus()
}
onMounted(async () => {
  document.body.classList.add('aitab-hosted')
  window.addEventListener('message', onMessage)
  // The host already checks account changes on focus and storage events. Focusing
  // the iframe on the first photo click must not unmount the clicked tile.
  if (window.parent === window) window.addEventListener('focus', onFocus)
  else document.addEventListener('visibilitychange', onVisibility)
  if (window.parent !== window) window.parent.postMessage({ type: 'aitab-album-ready' }, location.origin)
  await checkIdentity()
})
onBeforeUnmount(() => { epoch++; clearGallery(); api.dispose(); clearTimeout(focusTimer); window.removeEventListener('message', onMessage); window.removeEventListener('focus', onFocus); document.removeEventListener('visibilitychange', onVisibility); document.body.classList.remove('aitab-hosted') })
</script>

<template>
  <UApp :locale="uiLocale">
    <div v-if="error" role="alert" class="px-4 py-2 text-red-600 dark:text-red-400">{{ error }}</div>
    <div v-if="progress" role="status" class="px-4 py-2 text-muted">{{ progress }}</div>
    <template v-if="!invalid && !checking && config?.enabled">
      <div v-if="view !== 'albums'" class="flex flex-wrap gap-2 items-center px-4 py-3" :class="{ 'pt-16': view === 'photos' }">
        <UButton v-if="view === 'manage'" color="neutral" variant="soft" label="返回" :disabled="busy" @click="changeView('photos')" />
        <UButton v-if="albumId" color="neutral" variant="soft" :label="`${albumName} ×`" :disabled="busy" @click="albumId = ''; reload()" />
        <UButton color="neutral" variant="soft" :label="favorite ? '全部照片' : '收藏'" :disabled="busy" @click="favorite = !favorite; reload()" />
        <form class="flex gap-2" @submit.prevent="!busy && reload()"><UInput v-model="search" type="search" aria-label="搜索照片" placeholder="搜索照片" :disabled="busy" /><UButton type="submit" label="搜索" :disabled="busy" /></form>
        <USelect v-model="sort" aria-label="排序" :disabled="busy" :items="[{ label: '最新', value: 'newest' }, { label: '最早', value: 'oldest' }, { label: '名称', value: 'name' }]" @update:model-value="reload" />
      </div>
      <PhotosProvider :photos="adaptedPhotos" :status="status" :total-count="total" :has-more="hasMore" :is-loading-more="loadingMore || busy" :refresh="refresh" :load-more="loadMore" :ensure-photo="reload">
        <MasonryRoot v-if="view === 'photos'" :photos="adaptedPhotos" @open-viewer="viewerIndex = $event; viewerOpen = true">
          <template #actions>
            <div class="pointer-events-auto flex items-center gap-1">
              <UButton color="neutral" variant="ghost" icon="tabler:album" aria-label="相册" :disabled="busy" @click="changeView('albums')" />
              <UButton color="neutral" variant="ghost" icon="tabler:settings" aria-label="管理照片" :disabled="busy" @click="changeView('manage')" />
              <template v-if="config.uploadsEnabled"><UButton as="label" for="aitab-photo-upload" color="neutral" variant="ghost" label="上传" :disabled="busy" class="cursor-pointer" /><input id="aitab-photo-upload" type="file" class="hidden" accept="image/jpeg,image/png,image/webp,image/gif" multiple :disabled="busy" @change="upload"></template>
            </div>
          </template>
        </MasonryRoot>
        <PhotoViewer v-if="viewerOpen" :photos="adaptedPhotos" :current-index="viewerIndex" :is-open="viewerOpen" @close="viewerOpen = false" @index-change="viewerIndex = $event" />
      </PhotosProvider>
      <AitabAlbums v-if="view === 'albums'" :albums="albums" :photos="photos" :disabled="busy" @select="selectAlbum" @create="createAlbum" @rename="renameAlbum" @remove="removeAlbum" />
      <div v-if="view === 'albums'" class="px-4 pb-4"><UButton color="neutral" variant="soft" label="返回照片" :disabled="busy" @click="changeView('photos')" /></div>
      <div v-if="view === 'manage'" class="px-4 pb-6">
        <div class="flex flex-wrap gap-3 mb-4">
          <UButton color="neutral" variant="soft" label="收藏" :disabled="busy || !selected.length" @click="perform('favorite', { favorite: true })" />
          <UButton color="neutral" variant="soft" label="取消收藏" :disabled="busy || !selected.length" @click="perform('favorite', { favorite: false })" />
          <USelect :model-value="moveTarget" aria-label="移动到相册" placeholder="移动到相册" :disabled="busy || !selected.length" :items="[{ label: '移出相册', value: '__none' }, ...albums.map(a => ({ label: a.name, value: a.id }))]" @update:model-value="movePhotos" />
          <UButton color="error" variant="soft" label="删除" :disabled="busy || !selected.length" @click="openDialog('deletePhotos')" />
        </div>
        <div v-for="photo in photos" :key="photo.id" class="flex items-center gap-3 py-2 border-b border-neutral-200 dark:border-neutral-700">
          <UCheckbox :model-value="selected.includes(photo.id)" :disabled="busy" :aria-label="`选择 ${photo.name}`" @update:model-value="toggle(photo.id)" />
          <img v-if="photo.state === 'ready'" :src="photo.thumbnailUrl" :alt="photo.name" class="size-12 object-cover rounded">
          <span v-else class="size-12 text-xs flex items-center">图片不可用</span>
          <span class="flex-1 truncate">{{ photo.name }}</span><UButton color="neutral" variant="ghost" label="重命名" :disabled="busy" @click="renamePhoto(photo.id)" />
        </div>
        <UButton v-if="hasMore" color="neutral" variant="soft" label="加载更多" :disabled="busy || loadingMore" class="mt-4" @click="loadMore" />
      </div>
    </template>
    <UModal :open="!!dialog" :title="dialogTitle" :dismissible="!busy" @update:open="!$event && (dialog = null)">
      <template #body>
        <form :aria-label="dialogTitle" class="space-y-4" @submit.prevent="submitDialog">
          <UInput v-if="isNameDialog" v-model="dialogName" autofocus :aria-label="dialog === 'renamePhoto' ? '照片名称' : '相册名称'" :placeholder="dialog === 'renamePhoto' ? '照片名称' : '相册名称'" :disabled="busy" class="w-full" />
          <p v-else class="text-muted">{{ dialog === 'removeAlbum' ? '删除相册？照片会保留。' : `删除选中的 ${selected.length} 张照片？` }}</p>
          <div class="flex justify-end gap-2">
            <UButton color="neutral" variant="soft" label="取消" :disabled="busy" @click="dialog = null" />
            <UButton type="submit" :color="isNameDialog ? 'primary' : 'error'" :label="isNameDialog ? '保存' : '删除'" :disabled="busy || (isNameDialog && !dialogName.trim())" />
          </div>
        </form>
      </template>
    </UModal>
  </UApp>
</template>
