<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { Alert, Button, Empty, Select } from 'ant-design-vue';
import { imageSource as draftImageSource, itemLayout, record, type PreviewDesktop } from './desktop-preview';

const props = defineProps<{ desktop: PreviewDesktop }>();
const groupIndex = ref(0);
const folders = ref<{ name: string; children: unknown[] }[]>([]);
const icons = ref<{ nativeIconDefaults: Record<string, string>; nativeIconUrl: (component: string, existing: string) => string }>();
const iconError = ref('');
const failedImages = ref(new Set<string>());
onMounted(async () => {
  const path = '/ddli.cn/app-icons.mjs';
  try { icons.value = await import(/* @vite-ignore */ path); }
  catch { iconError.value = '组件图标读取失败，当前仅显示草稿中的图标地址。'; }
});
function imageSource(value: unknown) {
  const item = record(value), src = draftImageSource(value), component = item.component;
  return typeof component === 'string' && icons.value && Object.hasOwn(icons.value.nativeIconDefaults, component) ? icons.value.nativeIconUrl(component, src) : src;
}
watch(() => props.desktop, () => { groupIndex.value = 0; folders.value = []; });
watch(groupIndex, () => { folders.value = []; });
const groups = computed(() => props.desktop?.navConfig || []);
const items = computed(() => folders.value.length ? folders.value[folders.value.length - 1]!.children : groups.value[groupIndex.value]?.children || []);
const options = computed(() => groups.value.map((group, index) => ({ label: group.name || `分组 ${index + 1}`, value: index })));
function label(value: unknown) {
  const item = record(value);
  return typeof item.name === 'string' && item.name ? item.name : typeof item.component === 'string' ? item.component : '未命名';
}
function openFolder(value: unknown) {
  const item = record(value);
  if (item.type === 'folder' && Array.isArray(item.children)) folders.value.push({ name: label(item), children: item.children });
}
function style(value: unknown) {
  const layout = itemLayout(value);
  // Folder contents use their own flow; saved desktop coordinates apply to groups only.
  return { gridColumn: !folders.value.length && layout.x ? `${layout.x} / span ${layout.width}` : `span ${layout.width}`, gridRow: !folders.value.length && layout.y ? `${layout.y} / span ${layout.height}` : `span ${layout.height}` };
}
</script>

<template>
 <section aria-label="默认桌面预览" class="space-y-3">
  <div class="flex flex-wrap items-center justify-between gap-3">
   <div><h2 class="text-base font-semibold">草稿布局预览</h2><p class="text-xs text-muted-foreground">仅预览布局和内容，不运行动态应用；坐标按 14 列展示，无对应坐标时自动排列。</p></div>
   <Select v-if="groups.length" v-model:value="groupIndex" aria-label="选择预览分组" :options="options" class="min-w-40 max-w-full" />
  </div>
  <Alert v-if="iconError" type="warning" show-icon :message="iconError" />
  <Empty v-if="!groups.length" description="没有桌面分组可预览" />
  <template v-else>
   <div v-if="folders.length" class="flex flex-wrap items-center gap-2 text-sm">
    <Button size="small" @click="folders.pop()">返回上一级</Button>
    <span>{{ folders.map(folder => folder.name).join(' / ') }}</span>
   </div>
   <Empty v-if="!items.length" :description="folders.length ? '文件夹为空' : '此分组没有内容'" />
   <div v-else class="desktop-preview-scroll" tabindex="0" aria-label="桌面布局，可横向滚动">
    <div class="desktop-preview-grid">
     <template v-for="(value, index) in items" :key="index">
      <Button v-if="record(value).type === 'folder' && Array.isArray(record(value).children)" type="text" class="desktop-preview-item desktop-preview-folder" :style="style(value)" @click="openFolder(value)">
       <span class="desktop-preview-folder-icons"><template v-for="(child, childIndex) in (record(value).children as unknown[]).slice(0, 4)" :key="childIndex"><img v-if="imageSource(child) && !failedImages.has(imageSource(child))" :src="imageSource(child)" alt="" referrerpolicy="no-referrer" @error="failedImages.add(imageSource(child))" /><span v-else class="desktop-preview-placeholder" :title="imageSource(child) ? '图标加载失败' : '未设置图标'">{{ label(child).slice(0, 1) }}</span></template></span>
       <span class="desktop-preview-name">{{ label(value) }}</span><span class="desktop-preview-meta">文件夹 · {{ itemLayout(value).height }}×{{ itemLayout(value).width }}</span>
      </Button>
      <div v-else class="desktop-preview-item" :style="style(value)">
       <img v-if="imageSource(value) && !failedImages.has(imageSource(value))" class="desktop-preview-icon" :src="imageSource(value)" alt="" referrerpolicy="no-referrer" @error="failedImages.add(imageSource(value))" />
       <span v-else class="desktop-preview-placeholder" :title="imageSource(value) ? '图标加载失败' : '未设置图标'">{{ label(value).slice(0, 1) }}</span>
       <span class="desktop-preview-name">{{ label(value) }}</span><span class="desktop-preview-meta">{{ record(value).type === 'component' ? '应用' : '图标' }} · {{ itemLayout(value).height }}×{{ itemLayout(value).width }}</span>
      </div>
     </template>
    </div>
   </div>
  </template>
 </section>
</template>

<style scoped>
.desktop-preview-scroll { max-width: 100%; max-height: 520px; overflow: auto; padding: 12px; border: 1px solid hsl(var(--border)); border-radius: 8px; }
.desktop-preview-grid { display: grid; grid-template-columns: repeat(14, 72px); grid-auto-rows: 72px; grid-auto-flow: row; gap: 6px; width: max-content; }
.desktop-preview-item { min-width: 0; overflow: hidden; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; padding: 5px; border: 1px solid hsl(var(--border)); border-radius: 8px; background: hsl(var(--muted)); color: inherit; text-align: center; }
.desktop-preview-folder { height: 100%; cursor: pointer; }
.desktop-preview-folder:focus-visible, .desktop-preview-scroll:focus-visible { outline: 2px solid hsl(var(--primary)); outline-offset: 2px; }
.desktop-preview-icon, .desktop-preview-placeholder { width: 24px; height: 24px; object-fit: contain; border-radius: 4px; }
.desktop-preview-placeholder { display: inline-flex; align-items: center; justify-content: center; background: hsl(var(--background)); font-size: 12px; }
.desktop-preview-folder-icons { display: grid; grid-template-columns: repeat(2, 18px); gap: 2px; }
.desktop-preview-folder-icons img, .desktop-preview-folder-icons .desktop-preview-placeholder { width: 18px; height: 18px; object-fit: contain; }
.desktop-preview-name { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
.desktop-preview-meta { max-width: 100%; overflow: hidden; white-space: nowrap; font-size: 10px; }
</style>
