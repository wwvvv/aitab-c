<script setup lang="ts">
import { uploadPlatformFile } from '#aitab-platform-files'
import { createGalleryApi, galleryThumbnail } from '~/utils/aitab-gallery.mjs'
import { en, zh_cn, zh_tw } from '@nuxt/ui/locale'

const colorMode = useColorMode()
const { locale, setLocale } = useI18n()
const uiLocale = computed(() => locale.value === 'en' ? en : locale.value.startsWith('zh-Hant') ? zh_tw : zh_cn)
const photos = ref<Photo[]>([])
const status = ref<'idle' | 'pending' | 'success' | 'error'>('idle')
const authenticated = ref(false)
const invalid = ref(false)
const busy = ref(false)
const error = ref('')
const viewerOpen = ref(false)
const viewerIndex = ref(0)

watch(viewerOpen, open => {
  if (window.parent !== window) window.parent.postMessage({ type: 'aitab-album-preview', open }, location.origin)
}, { flush: 'sync' })

const api = createGalleryApi(() => {
  invalid.value = true
  authenticated.value = false
  photos.value = []
  viewerOpen.value = false
  error.value = '账号状态已变化，请重新打开相册'
}, { uploadPlatformFile })

const messageOf = (failure: unknown) => failure instanceof Error ? failure.message : '相册请求失败'
async function reload() {
  if (invalid.value || status.value === 'pending') return
  status.value = 'pending'
  error.value = ''
  viewerOpen.value = false
  try {
    await api.session()
    authenticated.value = true
    photos.value = await api.photos()
    status.value = 'success'
  } catch (failure) {
    photos.value = []
    status.value = 'error'
    if (!invalid.value) error.value = messageOf(failure)
  }
}

async function upload(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files || [])
  input.value = ''
  if (!files.length || busy.value || status.value === 'pending' || invalid.value || !authenticated.value) return
  busy.value = true
  error.value = ''
  const failures: string[] = []
  try {
    for (const file of files) {
      try {
        if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) throw Error('请选择 JPG、PNG、GIF 或 WebP 图片')
        if (!file.size || file.size > 100 * 1024 * 1024) throw Error('请选择 100 MiB 以内的非空图片')
        await api.upload(file, await galleryThumbnail(file))
      } catch (failure) {
        if (invalid.value) return
        failures.push(`${file.name}：${messageOf(failure)}`)
      }
    }
    await reload()
    if (!invalid.value && failures.length) error.value = [error.value, ...failures].filter(Boolean).join('；')
  } finally {
    busy.value = false
  }
}

async function checkIdentity() {
  if (invalid.value || status.value === 'pending' || busy.value) return
  if (!authenticated.value) { await reload(); return }
  try { await api.session() } catch (failure) { if (!invalid.value) error.value = messageOf(failure) }
}
function onMessage(event: MessageEvent) {
  if (window.parent === window || event.source !== window.parent || event.origin !== location.origin) return
  const data = event.data
  if (data?.type === 'aitab-album-identity-check') { void checkIdentity(); return }
  if (data?.type !== 'aitab-album-system') return
  if (data.theme === 'dark' || data.theme === 'light') colorMode.preference = data.theme
  if (typeof data.accent === 'string' && CSS.supports('color', data.accent)) document.documentElement.style.setProperty('--ui-primary', data.accent)
  const locales: Record<string, typeof locale.value> = { 'zh-CN': 'zh-Hans', 'zh-TW': 'zh-Hant-TW', en: 'en' }
  if (locales[data.locale]) void setLocale(locales[data.locale])
}
function onVisibility() {
  if (document.visibilityState === 'visible') void checkIdentity()
}
onMounted(() => {
  document.body.classList.add('aitab-hosted')
  window.addEventListener('message', onMessage)
  document.addEventListener('visibilitychange', onVisibility)
  if (window.parent !== window) window.parent.postMessage({ type: 'aitab-album-ready' }, location.origin)
  else window.addEventListener('focus', checkIdentity)
  void reload()
})
onBeforeUnmount(() => {
  api.dispose()
  window.removeEventListener('message', onMessage)
  window.removeEventListener('focus', checkIdentity)
  document.removeEventListener('visibilitychange', onVisibility)
  document.body.classList.remove('aitab-hosted')
})
</script>

<template>
  <UApp :locale="uiLocale">
    <div v-if="error" role="alert" class="px-4 py-2 text-red-600 dark:text-red-400">{{ error }}</div>
    <PhotosProvider v-if="authenticated" :photos="photos" :status="status" :total-count="photos.length" :has-more="false" :is-loading-more="false" :refresh="reload" :load-more="reload" :ensure-photo="reload">
      <MasonryRoot :photos="photos" @open-viewer="viewerIndex = $event; viewerOpen = true">
        <template #actions>
          <div class="pointer-events-auto flex items-center gap-1">
            <UButton color="neutral" variant="ghost" class="aitab-gallery-action" label="刷新" :disabled="busy || status === 'pending'" @click="reload" />
            <UButton as="label" for="aitab-photo-upload" color="neutral" variant="ghost" class="aitab-gallery-action cursor-pointer" :label="busy ? '上传中…' : '上传'" :disabled="busy || status === 'pending'" />
            <input id="aitab-photo-upload" type="file" class="hidden" accept="image/jpeg,image/png,image/webp,image/gif" multiple :disabled="busy || status === 'pending'" @change="upload">
          </div>
        </template>
      </MasonryRoot>
      <PhotoViewer v-if="viewerOpen" :photos="photos" :current-index="viewerIndex" :is-open="viewerOpen" @close="viewerOpen = false" @index-change="viewerIndex = $event" />
    </PhotosProvider>
  </UApp>
</template>

<style scoped>
.aitab-gallery-action {
  color: var(--aitab-topbar-text);
  background: var(--aitab-topbar-bg);
}

.aitab-gallery-action:hover,
.aitab-gallery-action:focus-visible {
  background: var(--aitab-topbar-action-hover);
}

.aitab-gallery-action:is(:disabled, [aria-disabled="true"], [disabled]) {
  color: var(--aitab-topbar-muted);
  opacity: 1;
  cursor: default;
}
</style>
