<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { Alert, AutoComplete, Button, Checkbox, ConfigProvider, Dropdown, Input, Menu, Modal, Pagination, Select, Spin, message } from 'ant-design-vue';
import { ddli, session } from '#/api/ddli';

type Channel = { key: string; type: string; name: string; enabled: boolean };
type FileRow = { id: string; path: string; name: string; size: number | null; type: string; channel: string; channelName: string; createdAt: number | null; previewable: boolean; tags: string[]; listType: string; label: string; blocked: boolean };
type Directory = { id: string; path: string; name: string; count: number };
type Entry = { kind: 'file'; data: FileRow } | { kind: 'folder'; data: Directory };
type Result = { items: FileRow[]; directories: Directory[]; total: number; page: number; pageSize: number; directory: string; fileCount: number; folderCount: number };
type Failure = { id: string; message: string };
type ActionResult = { succeeded: { id: string; newId?: string }[]; failed: Failure[] };

const base = '/dtab/admin/storage';
const emit = defineEmits<{ 'busy-change': [busy: boolean] }>();
const loading = ref(false), working = ref(false), uploading = ref(false), error = ref(''), failures = ref<Failure[]>([]);
const entries = ref<Entry[]>([]), selected = ref<string[]>([]);
const page = ref(1), pageSize = ref(25), total = ref(0), fileCount = ref(0), folderCount = ref(0);
const directory = ref(''), view = ref<'grid' | 'list'>('grid'), showFilters = ref(false);
const channels = ref<Channel[]>([]), uploadChannel = ref<string>(), uploadFiles = ref<File[]>([]), fileInput = ref<HTMLInputElement | null>(null);
const uploadTarget = ref('');
const filters = reactive({ search: '', channel: '', channelName: '', fileType: '', listType: '', accessStatus: '', label: '', recursive: 'false', sort: 'time', order: 'desc' });
const applied = reactive({ ...filters });
const modal = ref<'upload' | 'delete' | 'move' | 'rename' | 'tags' | 'listType' | 'details' | 'preview' | ''>('');
const active = ref<Entry | null>(null), destination = ref(''), directories = ref<string[]>([]);
const renameValue = ref(''), tagValue = ref(''), tagAction = ref('set'), listValue = ref('None');
const detailName = ref(''), detailType = ref(''), copyFormat = ref('url');
let request = 0;

const channelOptions = computed(() => channels.value.filter(c => c.enabled).map(c => ({ label: `${c.name} (${c.type})`, value: c.key })));
const crumbs = computed(() => {
  const parts = directory.value ? directory.value.split('/') : [];
  return parts.map((name, index) => ({ name, path: parts.slice(0, index + 1).join('/') }));
});
const selectedEntries = computed(() => entries.value.filter(entry => selected.value.includes(key(entry))));
const allSelected = computed(() => entries.value.length > 0 && selected.value.length === entries.value.length);
const onlyFiles = computed(() => selectedEntries.value.length > 0 && selectedEntries.value.every(entry => entry.kind === 'file'));
const directoryOptions = computed(() => [{ label: '根目录', value: '' }, ...directories.value.map(path => ({ label: path, value: path }))]);
const formatOptions = [{ label: 'URL', value: 'url' }, { label: 'Markdown', value: 'markdown' }, { label: 'HTML', value: 'html' }, { label: 'BBCode', value: 'bbcode' }];
const fileUrl = (id: string, download = false) => `${base}/file?${new URLSearchParams({ id, ...(download ? { download: '1' } : {}) })}`;
const key = (entry: Entry) => `${entry.kind}:${entry.data.id}`;
const size = (n: number | null) => n == null ? '—' : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;
const time = (n: number | null) => { if (n == null) return '—'; const d = new Date(n); return Number.isNaN(d.getTime()) ? String(n) : d.toLocaleString('zh-CN', { hour12: false }); };
const errorText = (e: unknown) => e instanceof Error ? e.message : '操作失败';
function query() {
  const includeTags: string[] = [], excludeTags: string[] = [], words: string[] = [];
  for (const part of applied.search.trim().split(/\s+/).filter(Boolean)) {
    if (part.startsWith('-#') && part.length > 2) excludeTags.push(part.slice(2));
    else if (part.startsWith('#') && part.length > 1) includeTags.push(part.slice(1));
    else words.push(part);
  }
  return { ...applied, search: words.join(' '), includeTags: includeTags.join(','), excludeTags: excludeTags.join(','), dir: directory.value, page: String(page.value), pageSize: String(pageSize.value) };
}
async function load(append = false) {
  const serial = ++request, nextPage = append ? page.value + 1 : page.value;
  loading.value = true; error.value = '';
  if (!append) { entries.value = []; selected.value = []; }
  try {
    const data = await ddli<Result>(`${base}/files?${new URLSearchParams({ ...query(), page: String(nextPage) })}`);
    if (serial !== request) return;
    const nextEntries: Entry[] = [...data.directories.map(data => ({ kind: 'folder' as const, data })), ...data.items.map(data => ({ kind: 'file' as const, data }))];
    entries.value = append ? [...entries.value, ...nextEntries.filter(entry => !entries.value.some(existing => key(existing) === key(entry)))] : nextEntries;
    total.value = data.total; page.value = data.page; pageSize.value = data.pageSize;
    fileCount.value = data.fileCount; folderCount.value = data.folderCount;
  } catch (e) { if (serial === request) error.value = errorText(e); }
  finally { if (serial === request) loading.value = false; }
}
async function loadChannels() {
  try { const result = await ddli<{ channels: Channel[] }>(`${base}/service`); channels.value = result.channels; }
  catch (e) { error.value = errorText(e); }
}
function applyFilters() { Object.assign(applied, filters); page.value = 1; selected.value = []; void load(); }
function resetFilters() { Object.assign(filters, { search: '', channel: '', channelName: '', fileType: '', listType: '', accessStatus: '', label: '', recursive: 'false', sort: 'time', order: 'desc' }); applyFilters(); }
function navigate(path: string) { directory.value = path; page.value = 1; selected.value = []; void load(); }
function changePage(next: number, nextSize: number) { page.value = nextSize === pageSize.value ? next : 1; pageSize.value = nextSize; selected.value = []; void load(); }
function toggle(entry: Entry, checked: boolean) { const id = key(entry); selected.value = checked ? [...selected.value.filter(item => item !== id), id] : selected.value.filter(item => item !== id); }
function toggleAll(checked: boolean) { selected.value = checked ? entries.value.map(key) : []; }
function targets() {
  return { ids: selectedEntries.value.filter((entry): entry is Extract<Entry, { kind: 'file' }> => entry.kind === 'file').map(entry => entry.data.id), folders: selectedEntries.value.filter((entry): entry is Extract<Entry, { kind: 'folder' }> => entry.kind === 'folder').map(entry => entry.data.path) };
}
function choose(entry: Entry) { selected.value = [key(entry)]; }
function openDetails(entry: Entry) {
  if (entry.kind !== 'file') return;
  active.value = entry; detailName.value = entry.data.name; detailType.value = entry.data.type; modal.value = 'details';
}
function openRename(entry?: Entry) {
  if (entry) choose(entry);
  const target = entry || selectedEntries.value[0];
  if (!target) return;
  renameValue.value = target.data.path.split('/').pop() || ''; modal.value = 'rename';
}
async function openMove() {
  if (working.value) return;
  destination.value = ''; error.value = ''; working.value = true;
  try { const result = await ddli<{ directories: string[] }>(`${base}/directories`); directories.value = result.directories; modal.value = 'move'; }
  catch (e) { error.value = errorText(e); }
  finally { working.value = false; }
}
function openTags() { const entry = selectedEntries.value.length === 1 ? selectedEntries.value[0] : null; tagValue.value = entry?.kind === 'file' ? entry.data.tags.join(', ') : ''; tagAction.value = 'set'; modal.value = 'tags'; }
async function mutate(action: string, extra: Record<string, unknown> = {}) {
  if (working.value) return;
  working.value = true; error.value = ''; failures.value = [];
  try {
    const result = await ddli<ActionResult>(`${base}/file-actions`, 'POST', { action, ...targets(), ...extra });
    failures.value = result.failed;
    if (result.succeeded.length) message.success(`已处理 ${result.succeeded.length} 项`);
    modal.value = ''; await load();
  } catch (e) { modal.value = ''; error.value = errorText(e); }
  finally { working.value = false; }
}
async function saveDetails() {
  if (!active.value || active.value.kind !== 'file' || working.value) return;
  working.value = true; error.value = ''; failures.value = [];
  try {
    const result = await ddli<ActionResult>(`${base}/file-actions`, 'POST', { action: 'metadata', ids: [active.value.data.id], fileName: detailName.value, fileType: detailType.value });
    failures.value = result.failed;
    if (result.succeeded.length) message.success('已保存');
    modal.value = ''; await load();
  } catch (e) { modal.value = ''; error.value = errorText(e); }
  finally { working.value = false; }
}
async function remove() {
  if (working.value) return;
  working.value = true; error.value = ''; failures.value = [];
  try {
    const result = await ddli<{ deleted: string[]; failed: Failure[] }>(`${base}/files`, 'DELETE', targets());
    failures.value = result.failed;
    if (result.deleted.length) message.success(`已移除 ${result.deleted.length} 条记录`);
    modal.value = ''; await load();
  } catch (e) { modal.value = ''; error.value = errorText(e); }
  finally { working.value = false; }
}
function openUpload() { uploadTarget.value = directory.value; uploadFiles.value = []; error.value = ''; failures.value = []; modal.value = 'upload'; }
function chooseUpload(event: Event) { uploadFiles.value = Array.from((event.target as HTMLInputElement).files || []); }
async function upload() {
  const channel = channels.value.find(c => c.key === uploadChannel.value && c.enabled);
  if (!channel || !uploadFiles.value.length || working.value) return;
  working.value = true; uploading.value = true; error.value = ''; failures.value = [];
  const uploadDirectory = uploadTarget.value;
  let succeeded = 0;
  try {
    const auth = await session();
    for (const file of uploadFiles.value) {
      try {
        const body = new FormData(); body.append('file', file);
        const params = new URLSearchParams({ channel: channel.type, channelName: channel.name, dir: uploadDirectory });
        const response = await fetch(`${base}/upload?${params}`, { method: 'POST', headers: { 'X-Dtab-Client': 'newtab-v1', 'X-Dtab-CSRF': auth.csrfToken }, credentials: 'same-origin', cache: 'no-store', redirect: 'error', body });
        const result = await response.json();
        if (!response.ok || result.code !== 200) throw new Error(result.msg || '上传失败');
        succeeded++;
      } catch (e) { failures.value.push({ id: file.name, message: errorText(e) }); }
    }
    if (succeeded) message.success(`已上传 ${succeeded} 个文件`);
    uploadFiles.value = []; if (fileInput.value) fileInput.value.value = '';
    if (succeeded && !failures.value.length) modal.value = '';
    await load();
  } catch (e) { error.value = errorText(e); }
  finally { working.value = false; uploading.value = false; }
}
function escapeHtml(value: string) { return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
function formatLink(file: FileRow) {
  const url = new URL(fileUrl(file.id), window.location.origin).href;
  if (copyFormat.value === 'markdown') return `[${file.name.replace(/\\/g, '\\\\').replace(/[[\]]/g, '\\$&')}](${url.replace(/[()]/g, '\\$&')})`;
  if (copyFormat.value === 'html') return `<a href="${escapeHtml(url)}">${escapeHtml(file.name)}</a>`;
  if (copyFormat.value === 'bbcode') return `[url=${url.replace(/[\[\]]/g, encodeURIComponent)}]${file.name.replace(/[\[\]]/g, encodeURIComponent)}[/url]`;
  return url;
}
async function copyEntries(chosen: Entry[]) {
  if (!chosen.length || working.value) return;
  working.value = true; error.value = ''; failures.value = [];
  try {
    const files = new Map<string, FileRow>();
    for (const entry of chosen) {
      if (entry.kind === 'file') { files.set(entry.data.id, entry.data); continue; }
      try {
        let current = 1, count = 0;
        do {
          const params = new URLSearchParams({ dir: entry.data.path, recursive: 'true', page: String(current), pageSize: '100' });
          const result = await ddli<Result>(`${base}/files?${params}`);
          for (const file of result.items) files.set(file.id, file);
          count = result.total; current++;
        } while ((current - 1) * 100 < count);
      } catch (e) { failures.value.push({ id: entry.data.path, message: errorText(e) }); }
    }
    if (files.size) { await navigator.clipboard.writeText([...files.values()].map(formatLink).join('\n')); message.success(`已复制 ${files.size} 个链接`); }
  } catch (e) { error.value = errorText(e); }
  finally { working.value = false; }
}
function preview(entry: Entry) { if (entry.kind === 'folder') navigate(entry.data.path); else { active.value = entry; modal.value = 'preview'; } }
watch(working, value => emit('busy-change', value), { flush: 'sync' });
onBeforeUnmount(() => emit('busy-change', false));
onMounted(() => { void load(); void loadChannels(); });
</script>

<template>
  <ConfigProvider :component-disabled="working">
  <div class="file-manager">
    <Alert v-if="error && modal !== 'upload'" :message="error" type="error" show-icon closable @close="error = ''" />
    <Alert v-if="failures.length && modal !== 'upload'" type="error" show-icon closable message="部分操作失败" :description="failures.map(item => `${item.id}: ${item.message}`).join('；')" @close="failures = []" />
    <div class="toolbar">
      <Input v-model:value="filters.search" aria-label="搜索文件" placeholder="搜索文件、#标签、-#标签" allow-clear class="search" @press-enter="applyFilters" />
      <Button type="primary" @click="applyFilters">搜索</Button>
      <Button :aria-expanded="showFilters" @click="showFilters = !showFilters">筛选</Button>
      <Button :loading="loading" :disabled="working" @click="load()">刷新</Button>
      <span class="spacer" />
      <Button :type="view === 'grid' ? 'primary' : 'default'" aria-label="网格视图" @click="view = 'grid'">网格</Button>
      <Button :type="view === 'list' ? 'primary' : 'default'" aria-label="列表视图" @click="view = 'list'">列表</Button>
      <Button type="primary" :disabled="working" @click="openUpload">上传</Button>
    </div>
    <div v-if="showFilters" class="toolbar filters">
      <Select v-model:value="filters.channel" aria-label="存储类型" :options="[{label:'全部存储类型',value:''}, ...Array.from(new Set(channels.map(c => c.type))).map(type => ({label:type,value:type}))]" />
      <Select v-model:value="filters.channelName" aria-label="存储渠道" :options="[{label:'全部渠道',value:''}, ...channels.map(c => ({label:c.name,value:c.name}))]" />
      <Select v-model:value="filters.fileType" aria-label="文件类型" :options="[{label:'全部文件类型',value:''},{label:'图片',value:'image'},{label:'视频',value:'video'},{label:'音频',value:'audio'},{label:'其他',value:'other'}]" />
      <Select v-model:value="filters.listType" aria-label="名单类型" :options="[{label:'全部名单',value:''},{label:'白名单',value:'White'},{label:'黑名单',value:'Block'},{label:'未设置',value:'None'}]" />
      <Select v-model:value="filters.accessStatus" aria-label="访问状态" :options="[{label:'全部状态',value:''},{label:'正常',value:'normal'},{label:'阻止',value:'blocked'}]" />
      <Select v-model:value="filters.label" aria-label="内容标签" :options="[{label:'全部内容',value:''},{label:'正常',value:'normal'},{label:'青少年',value:'teen'},{label:'成人',value:'adult'}]" />
      <Select v-model:value="filters.recursive" aria-label="搜索范围" :options="[{label:'文件夹视图',value:'false'},{label:'包含子文件夹',value:'true'}]" />
      <Button @click="applyFilters">应用</Button><Button @click="resetFilters">重置</Button>
    </div>
    <div class="toolbar breadcrumb">
      <Checkbox :disabled="working || loading" :checked="allSelected" :indeterminate="selected.length > 0 && !allSelected" aria-label="选择已加载的全部项目" @change="toggleAll($event.target.checked)">全选</Checkbox>
      <Button size="small" @click="navigate('')">主页</Button>
      <Button size="small" :disabled="working || !directory" @click="navigate(directory.split('/').slice(0, -1).join('/'))">上一级</Button>
      <template v-for="crumb in crumbs" :key="crumb.path"><span>/</span><Button type="link" size="small" @click="navigate(crumb.path)">{{ crumb.name }}</Button></template>
      <span class="spacer" /><span>{{ folderCount }} 个文件夹 · {{ fileCount }} 个文件</span>
      <Select v-model:value="filters.sort" aria-label="排序字段" :options="[{label:'时间',value:'time'},{label:'大小',value:'size'},{label:'原始名称',value:'rawName'},{label:'文件名称',value:'fileName'}]" @change="applyFilters" />
      <Select v-model:value="filters.order" aria-label="排序方向" :options="[{label:'降序',value:'desc'},{label:'升序',value:'asc'}]" @change="applyFilters" />
    </div>
    <div v-if="selected.length" class="toolbar selection">
      <span>已选 {{ selected.length }}</span>
      <Button :disabled="!selected.length || selected.length > 50 || working" @click="openMove">移动</Button>
      <Button :disabled="selected.length !== 1 || working" @click="openRename()">重命名</Button>
      <Button :disabled="!onlyFiles || selected.length > 50 || working" @click="openTags">标签</Button>
      <Button :disabled="!onlyFiles || selected.length > 50 || working" @click="listValue = 'None'; modal = 'listType'">名单</Button>
      <Button danger :disabled="!selected.length || selected.length > 50 || working" @click="modal = 'delete'">移除</Button>
      <Select v-model:value="copyFormat" aria-label="复制格式" :options="formatOptions" />
      <Button :disabled="!selected.length || working" @click="copyEntries(selectedEntries)">复制链接</Button>
    </div>
    <Spin :spinning="loading">
      <div v-if="entries.length" :class="view === 'grid' ? 'entry-grid' : 'entry-list'">
        <article v-for="entry in entries" :key="key(entry)" class="entry" :class="{ 'is-selected': selected.includes(key(entry)) }">
          <Checkbox class="entry-check" :disabled="working || loading" :checked="selected.includes(key(entry))" :aria-label="`选择 ${entry.data.name}`" @change="toggle(entry, $event.target.checked)" />
          <button class="entry-open" :disabled="working || loading" :aria-label="`${entry.kind === 'folder' ? '打开文件夹' : '预览文件'} ${entry.data.name}`" @click="preview(entry)">
            <div class="entry-art">
              <span v-if="entry.kind === 'folder'" class="folder-icon" aria-hidden="true"></span>
              <img v-else-if="entry.data.previewable && entry.data.type.startsWith('image/')" :src="fileUrl(entry.data.id)" :alt="entry.data.name" loading="lazy" />
              <span v-else class="file-icon" aria-hidden="true">{{ entry.data.type.startsWith('video/') ? '▶' : entry.data.type.startsWith('audio/') ? '♪' : '▤' }}</span>
            </div>
            <div class="entry-info"><div class="entry-name" :title="entry.data.name">{{ entry.data.name }}</div><div class="entry-meta">{{ entry.kind === 'folder' ? `${entry.data.count} 个文件` : size(entry.data.size) }}</div></div>
          </button>
          <Dropdown :disabled="working || loading" :trigger="['click']">
            <Button class="entry-actions" size="small" :disabled="working || loading" :aria-label="`${entry.data.name} 的操作`">操作</Button>
            <template #overlay>
              <Menu>
                <Menu.Item v-if="entry.kind === 'file'" key="details" @click="openDetails(entry)">详情</Menu.Item>
                <Menu.Item v-if="entry.kind === 'file'" key="download"><a :href="fileUrl(entry.data.id, true)" :aria-label="`下载 ${entry.data.name}`">下载</a></Menu.Item>
                <Menu.Item key="copy" @click="copyEntries([entry])">复制链接</Menu.Item>
                <Menu.Item key="rename" @click="openRename(entry)">重命名</Menu.Item>
                <Menu.Item key="move" @click="choose(entry); openMove()">移动</Menu.Item>
                <Menu.Item key="delete" danger @click="choose(entry); modal = 'delete'">移除</Menu.Item>
              </Menu>
            </template>
          </Dropdown>
        </article>
      </div>
      <div v-else class="empty">暂无文件</div>
    </Spin>
    <div class="toolbar"><Pagination :disabled="working || loading" :current="page" :page-size="pageSize" :total="total" :page-size-options="['25','50','100']" show-size-changer :show-total="(count: number) => `共 ${count} 项`" @change="changePage" /><Button v-if="page * pageSize < total" :disabled="working || loading" @click="load(true)">加载更多</Button></div>
    <Modal destroy-on-close :open="modal === 'upload'" title="上传文件" ok-text="上传" cancel-text="取消" :confirm-loading="uploading" :ok-button-props="{disabled:working || !uploadChannel || !uploadFiles.length}" :cancel-button-props="{disabled:working}" :closable="!working" :keyboard="!working" :mask-closable="false" @ok="upload" @cancel="modal = ''">
      <div class="dialog-fields">
        <Alert v-if="error" :message="error" type="error" show-icon />
        <Alert v-if="failures.length" message="部分文件上传失败" :description="failures.map(item => `${item.id}: ${item.message}`).join('；')" type="error" show-icon />
        <label for="storage-upload-channel">存储渠道</label>
        <Select id="storage-upload-channel" v-model:value="uploadChannel" :options="channelOptions" placeholder="选择存储渠道" aria-label="上传渠道" />
        <label for="storage-upload-directory">目录</label>
        <Input id="storage-upload-directory" v-model:value="uploadTarget" placeholder="根目录" aria-label="上传目录" />
        <label for="storage-upload-files">文件</label>
        <input id="storage-upload-files" ref="fileInput" type="file" multiple aria-label="选择上传文件" :disabled="working" @change="chooseUpload" />
      </div>
    </Modal>
    <Modal destroy-on-close :open="modal === 'delete'" :title="`确认移除 ${selected.length} 项？`" ok-text="移除" cancel-text="取消" :ok-button-props="{ danger: true }" :confirm-loading="working" @ok="remove" @cancel="modal = ''" />
    <Modal destroy-on-close :open="modal === 'move'" title="移动到" ok-text="移动" cancel-text="取消" :confirm-loading="working" @ok="mutate('move', { dir: destination })" @cancel="modal = ''">
      <AutoComplete v-model:value="destination" aria-label="目标文件夹" :options="directoryOptions" :filter-option="(input: string, option: any) => String(option?.label || '').includes(input) || String(option?.value || '').includes(input)" placeholder="根目录" class="full-width" />
    </Modal>
    <Modal destroy-on-close :open="modal === 'rename'" title="重命名" ok-text="保存" cancel-text="取消" :confirm-loading="working" @ok="mutate('rename', { name: renameValue })" @cancel="modal = ''">
      <Input v-model:value="renameValue" aria-label="新名称" @press-enter="mutate('rename', { name: renameValue })" />
    </Modal>
    <Modal destroy-on-close :open="modal === 'tags'" title="编辑标签" ok-text="保存" cancel-text="取消" :confirm-loading="working" @ok="mutate('tags', { tags: tagValue.split(',').map(tag => tag.trim()).filter(Boolean), tagAction })" @cancel="modal = ''">
      <div class="dialog-fields"><Select v-model:value="tagAction" aria-label="标签操作" :options="[{label:'替换',value:'set'},{label:'添加',value:'add'},{label:'移除',value:'remove'}]" /><Input v-model:value="tagValue" aria-label="标签，以逗号分隔" placeholder="标签，以逗号分隔" /></div>
    </Modal>
    <Modal destroy-on-close :open="modal === 'listType'" title="设置名单" ok-text="保存" cancel-text="取消" :confirm-loading="working" @ok="mutate('listType', { listType: listValue })" @cancel="modal = ''">
      <Select v-model:value="listValue" aria-label="名单类型" class="full-width" :options="[{label:'白名单',value:'White'},{label:'黑名单',value:'Block'},{label:'未设置',value:'None'}]" />
    </Modal>
    <Modal destroy-on-close :open="modal === 'details'" title="文件详情" ok-text="保存" cancel-text="取消" :confirm-loading="working" @ok="saveDetails" @cancel="modal = ''">
      <template v-if="active && active.kind === 'file'">
        <div class="details">
          <dl class="detail-grid">
            <div><dt>路径</dt><dd class="mono">{{ active.data.path }}</dd></div>
            <div><dt>大小</dt><dd class="mono">{{ size(active.data.size) }}</dd></div>
            <div><dt>创建时间</dt><dd class="mono">{{ time(active.data.createdAt) }}</dd></div>
            <div><dt>渠道</dt><dd>{{ active.data.channelName || active.data.channel }}</dd></div>
            <div><dt>标签</dt><dd>{{ active.data.tags?.join(', ') || '—' }}</dd></div>
            <div><dt>名单</dt><dd>{{ active.data.listType }}</dd></div>
            <div><dt>内容标签</dt><dd>{{ active.data.label }}</dd></div>
            <div><dt>状态</dt><dd>{{ active.data.blocked ? '阻止' : '正常' }}</dd></div>
          </dl>
          <div class="toolbar"><Button @click="choose(active); openRename(active)">重命名路径</Button><Button @click="choose(active); openTags()">编辑标签</Button></div>
          <label>显示名称<Input v-model:value="detailName" aria-label="显示名称" /></label><label>MIME 类型<Input v-model:value="detailType" aria-label="MIME 类型" /></label>
        </div>
      </template>
    </Modal>
    <Modal destroy-on-close :open="modal === 'preview'" :title="active?.data.name" :footer="null" @cancel="modal = ''">
      <template v-if="active && active.kind === 'file'">
        <img v-if="active.data.previewable" class="preview" :src="fileUrl(active.data.id)" :alt="active.data.name" />
        <video v-else-if="active.data.type.startsWith('video/')" class="preview" :src="fileUrl(active.data.id)" controls />
        <audio v-else-if="active.data.type.startsWith('audio/')" class="full-width" :src="fileUrl(active.data.id)" controls />
        <a :href="fileUrl(active.data.id, true)">下载</a>
        <Button type="link" @click="openDetails(active)">详情</Button>
      </template>
    </Modal>
  </div>
  </ConfigProvider>
</template>

<style scoped>
.file-manager { display: flex; flex-direction: column; gap: 14px; padding-top: 8px; }
.toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.toolbar .search { width: 260px; max-width: 100%; }
.toolbar .ant-select { min-width: 110px; }
.filters .ant-select { min-width: 140px; }
.spacer { flex: 1; }
.breadcrumb { min-height: 32px; }
.toolbar.selection { padding: 8px 12px; border: 1px solid hsl(var(--border)); border-radius: 8px; background: hsl(var(--muted) / 0.4); }
.entry-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 12px; }
.entry { position: relative; min-width: 0; border: 1px solid hsl(var(--border)); border-radius: 8px; overflow: hidden; transition: border-color .15s ease, box-shadow .15s ease; }
.entry:hover { border-color: hsl(var(--primary) / 0.55); }
.entry.is-selected { border-color: hsl(var(--primary)); box-shadow: 0 0 0 1px hsl(var(--primary)); }
.entry-check { position: absolute; z-index: 1; top: 8px; left: 8px; }
.entry-open { display: block; width: 100%; min-width: 0; padding: 0; border: 0; background: transparent; text-align: left; cursor: pointer; color: inherit; }
.entry-open:focus-visible { outline: 2px solid hsl(var(--ring)); outline-offset: -2px; }
.entry-art { display: flex; align-items: center; justify-content: center; height: 130px; background: hsl(var(--muted)); }
.entry-art img { width: 100%; height: 100%; object-fit: cover; }
.folder-icon { position: relative; width: 62px; height: 43px; border-radius: 4px; background: hsl(var(--primary)); }
.folder-icon::before { position: absolute; top: -8px; left: 0; width: 28px; height: 10px; border-radius: 4px 4px 0 0; background: hsl(var(--primary)); content: ''; }
.file-icon { font-size: 56px; line-height: 1; }
.entry-info { min-width: 0; padding: 8px; }
.entry-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
.entry-meta { color: hsl(var(--muted-foreground)); font-size: 12px; font-variant-numeric: tabular-nums; }
.entry-actions { margin: 0 8px 8px; }
.entry-list .entry-open { display: flex; align-items: center; padding-left: 34px; flex: 1; }
.entry-list .entry-art { flex: 0 0 56px; height: 56px; }
.entry-list .folder-icon { width: 33px; height: 23px; }
.entry-list .folder-icon::before { top: -5px; width: 15px; height: 6px; }
.entry-list .file-icon { font-size: 30px; }
.entry-list .entry-actions { margin: 8px; }
.empty { padding: 60px 0; color: hsl(var(--muted-foreground)); text-align: center; }
.dialog-fields, .details { display: flex; flex-direction: column; gap: 10px; }
.detail-grid { display: grid; grid-template-columns: 1fr; gap: 6px; margin: 0; padding: 10px 12px; border: 1px solid hsl(var(--border)); border-radius: 8px; font-size: 13px; }
.detail-grid > div { display: flex; justify-content: space-between; gap: 12px; }
.detail-grid dt { color: hsl(var(--muted-foreground)); flex: none; }
.detail-grid dd { margin: 0; text-align: right; word-break: break-all; }
.detail-grid dd.mono { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-variant-numeric: tabular-nums; }
.full-width { width: 100%; }
@media (max-width: 600px) { .entry-grid { grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); } }
</style>
