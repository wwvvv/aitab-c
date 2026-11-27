<script setup lang="ts">
// Adapted from Memora pages/albums/index.vue (MIT), revision d85dfc5b6db939d7934bc321f3fc540d2bc8748a.
// Preserve its stacked-photo spring animations; AiTab supplies owner-scoped albums and actions.
import { motion } from 'motion-v'

interface Album {
  id: string
  name: string
  count: number
  coverUrl?: string | null
}
const props = withDefaults(defineProps<{
  albums: Album[]
  photos?: { id: string; albumId?: string | null; thumbnailUrl?: string | null }[]
  disabled?: boolean
}>(), { photos: () => [], disabled: false })
const emit = defineEmits<{
  select: [id: string]
  create: []
  rename: [id: string]
  remove: [id: string]
}>()
const hoveredAlbum = ref<string | null>(null)
const displayPhotos = (album: Album) => {
  const urls: string[] = []
  if (album.coverUrl) urls.push(album.coverUrl)
  for (const photo of props.photos) {
    if (photo.albumId === album.id && photo.thumbnailUrl && !urls.includes(photo.thumbnailUrl)) urls.push(photo.thumbnailUrl)
    if (urls.length >= 3) break
  }
  return urls
}
// Original Memora card transforms.
const getPhotoTransform = (index: number, isHover: boolean) => {
  if (index === 0) return { x: 0, y: 0, rotate: 0 }
  if (index === 1) return isHover ? { x: -20, y: -16, rotate: -8 } : { x: -6, y: -4, rotate: -4 }
  return isHover ? { x: 28, y: -20, rotate: 10 } : { x: 8, y: -6, rotate: 5 }
}
const actions = (album: Album) => [
  { label: '重命名', icon: 'tabler:pencil', disabled: props.disabled, onSelect: () => emit('rename', album.id) },
  { label: '删除相册', icon: 'tabler:trash', color: 'error' as const, disabled: props.disabled, onSelect: () => emit('remove', album.id) },
]
</script>

<template>
  <section class="container mx-auto px-8 sm:px-6 lg:px-8 py-8" aria-label="相册">
    <div class="flex items-center justify-between mb-12">
      <h1 class="text-2xl font-semibold text-highlighted">相册</h1>
      <UButton label="新建相册" icon="tabler:plus" :disabled="disabled" @click="emit('create')" />
    </div>
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-16">
      <article
        v-for="album in albums"
        :key="album.id"
        @mouseenter="hoveredAlbum = album.id"
        @mouseleave="hoveredAlbum = null"
      >
        <button
          type="button"
          class="block w-full text-left cursor-pointer disabled:cursor-default"
          :disabled="disabled"
          :aria-label="`打开相册 ${album.name}`"
          @click="emit('select', album.id)"
        >
          <div class="relative h-48 mb-4 group">
            <motion.div
              v-for="(url, index) in displayPhotos(album)"
              :key="url"
              class="absolute inset-0 rounded-xl shadow-lg overflow-hidden bg-default"
              :initial="{ ...getPhotoTransform(index, false), opacity: 1 - index * 0.12 }"
              :animate="{ ...getPhotoTransform(index, hoveredAlbum === album.id), opacity: hoveredAlbum === album.id ? 1 : 1 - index * 0.12 }"
              :transition="{ type: 'spring', stiffness: 300, damping: 30, mass: 0.8 }"
              :style="{ zIndex: 3 - index }"
            >
              <ThumbImage class="w-full h-full object-cover" :src="url" :alt="album.name" />
              <motion.div
                v-if="index > 0"
                class="absolute inset-0 bg-black/10 dark:bg-black/30"
                :initial="{ opacity: 1 }"
                :animate="{ opacity: hoveredAlbum === album.id ? 0 : 1 }"
                :transition="{ duration: 0.3 }"
              />
            </motion.div>
            <div v-if="!displayPhotos(album).length" class="absolute inset-0 rounded-xl shadow-lg flex items-center justify-center border border-default bg-elevated">
              <Icon name="tabler:library-photo" class="size-10 text-dimmed" />
            </div>
          </div>
          <h2 class="truncate text-lg font-semibold text-highlighted transition-colors" :class="{ 'text-primary': hoveredAlbum === album.id }">{{ album.name }}</h2>
        </button>
        <div class="flex items-center justify-between mt-1">
          <span class="text-sm text-muted">{{ album.count }} 张</span>
          <UDropdownMenu :items="actions(album)">
            <UButton color="neutral" variant="ghost" icon="tabler:dots" :aria-label="`${album.name} 操作`" :disabled="disabled" />
          </UDropdownMenu>
        </div>
      </article>
    </div>
    <div v-if="!albums.length" class="py-16 text-center text-muted" role="status">暂无相册</div>
  </section>
</template>
