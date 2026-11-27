<script setup lang="ts">
import {computed,onMounted,reactive,ref,watch} from 'vue';
import {useWindowSize} from '@vueuse/core';
import {Page} from '@vben/common-ui';
import {Alert,Button,Input,InputNumber,Modal,Select,Switch,Table,Tag,message} from 'ant-design-vue';
import {ddli} from '#/api/ddli';
import AppStorageSettings from './app-storage-settings.vue';
import GallerySettings from './gallery-settings.vue';

type App={key:string;kind:'web'|'native';id:string;name:string;description:string;icon:string;cover:string;media:string[];tags:string[];featured:boolean;published:boolean;sortOrder:number;url:string|null;allowIframe:boolean|null;showCursor:boolean|null;component:string|null;nativeCategories:string[];reviewNote:string;requiresLogin:boolean;tier:string;capabilities:string[];settingsRevision?:number;wallpaperSlots?:number;bookSlots?:number;maxBookBytes?:number;stats:{adds:number;ratingCount:number;ratingAverage:number}};
type Summary={total:number;web:number;native:number;published:number;unpublished:number};
const categories=[['游戏','game'],['效率办公','productivity'],['跨境电商','cross-border-ecommerce'],['设计','design'],['开发工具','developer'],['教育','education'],['影音','media'],['实用工具','utility']].map(([label,value])=>({label,value}));
const nativeCategories=[['效率','efficiency'],['工具','tool'],['开发','develop'],['设计','design'],['创意','ideas'],['娱乐','game'],['其他','others']].map(([label,value])=>({label,value}));
const categoryName=(values:string[])=>values.map(v=>categories.find(c=>c.value===v)?.label||v).join('、')||'—';
const defaults=()=>({q:'',kind:'all',category:'',status:'all',featured:'all',sort:'latest'});
const filters=reactive(defaults()),applied=reactive(defaults());
const rows=ref<App[]>([]),summary=ref<Summary|null>(null);
const busy=ref(false),error=ref(''),dialogError=ref(''),dialog=ref(false),editing=ref<App|null>(null),deleting=ref<App|null>(null);
const configBusy=ref(false),locked=computed(()=>busy.value||configBusy.value);
const page=ref(1),pageSize=ref(20),total=ref(0);
const blank=()=>({name:'',description:'',icon:'',mediaText:'',nativeCategories:[] as string[],requiresLogin:false,wallpaperSlots:5,bookSlots:10,maxBookBytes:15*1024*1024,featured:false,published:false,sortOrder:0});
const form=reactive(blank());
const coverApi=ref<{coverFor:(row:App,icon:string,failedImages:Record<string,boolean>)=>string;sampleIconColor:(icon:string)=>Promise<number[]|null>;coverGradient:(color:number[]|null)=>string}|null>(null);
const coverColor=ref<number[]|null>(null),failedImages=ref<Record<string,boolean>>({});
const previewCover=computed(()=>editing.value&&coverApi.value?coverApi.value.coverFor({...editing.value,media:form.mediaText.split('\n').map(value=>value.trim()).filter(Boolean)},form.icon,failedImages.value):'');
const previewBackground=computed(()=>coverApi.value?.coverGradient(coverColor.value)||'linear-gradient(135deg, #b7bbc3, #777e89)');
let colorSequence=0;
watch([()=>form.icon,coverApi],async ([icon,api])=>{const sequence=++colorSequence;coverColor.value=null;if(api&&icon){const color=await api.sampleIconColor(icon);if(sequence===colorSequence)coverColor.value=color;}},{immediate:true});
watch([editing,()=>form.mediaText],()=>{failedImages.value={};},{flush:'sync'});
function failCover(event:Event){const url=(event.currentTarget as HTMLImageElement).getAttribute('src');if(url)failedImages.value[url]=true;}
const coverModuleUrl='/ddli.cn/app-center-listing.mjs';
void import(/* @vite-ignore */ coverModuleUrl).then(module=>{coverApi.value=module;}).catch(()=>{});
const {width:viewportWidth}=useWindowSize();
const columns=computed(()=>[{title:'应用',key:'name',width:260,ellipsis:true},{title:'分类',key:'category',width:200,ellipsis:true},{title:'组件标识',key:'identifier',width:180,ellipsis:true},{title:'登录要求',key:'requiresLogin',width:95},{title:'精选',key:'featured',width:75},{title:'状态',key:'published',width:85},{title:'添加 / 评分',key:'stats',width:150},{title:'操作',key:'actions',width:340,fixed:viewportWidth.value>=768?'right' as const:undefined}]);
async function refresh(){
 const params=new URLSearchParams({...applied,page:String(page.value),pageSize:String(pageSize.value)});
 const result=await ddli<{items:App[];total:number;page:number;pageSize:number;summary:Summary}>('/dtab/admin/apps?'+params);
 rows.value=result.items;total.value=result.total;page.value=result.page;pageSize.value=result.pageSize;summary.value=result.summary;
}
async function run(fn:()=>Promise<void>){if(busy.value)return;busy.value=true;error.value='';try{await fn();}catch(e){error.value=e instanceof Error?e.message:'操作失败';}finally{busy.value=false;}}
const load=()=>run(refresh);
function search(){if(busy.value)return;Object.assign(applied,filters);page.value=1;void load();}
function reset(){if(busy.value)return;Object.assign(filters,defaults());search();}
function changePage(value:{current?:number;pageSize?:number}){if(busy.value)return;const size=value.pageSize||20;page.value=size===pageSize.value?value.current||1:1;pageSize.value=size;void load();}
function payload(row:App){
 return {name:row.name,description:row.description,icon:row.icon,nativeCategories:row.nativeCategories,featured:row.featured,published:row.published,sortOrder:row.sortOrder};
}
function open(row:App){if(busy.value)return;editing.value=row;dialogError.value='';Object.assign(form,blank(),{name:row.name,description:row.description,icon:row.icon,mediaText:row.media.join('\n'),nativeCategories:[...row.nativeCategories],requiresLogin:row.requiresLogin,wallpaperSlots:row.wallpaperSlots??5,bookSlots:row.bookSlots??10,maxBookBytes:row.maxBookBytes??15*1024*1024,featured:row.featured,published:row.published,sortOrder:row.sortOrder});dialog.value=true;}
function validUrl(label:string,value:string){if(!value.trim())return;try{const url=new URL(value,window.location.origin);if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error();}catch{throw Error(label+'格式无效');}}
async function save(){
 if(locked.value||!editing.value)return;busy.value=true;dialogError.value='';error.value='';
 try{
  if(!form.name.trim())throw Error('请填写应用名称');
  validUrl('图标地址',form.icon);
  const capabilities=editing.value.capabilities;
  if(capabilities.includes('storage.wallpaper')&&(!Number.isSafeInteger(form.wallpaperSlots)||form.wallpaperSlots<1||form.wallpaperSlots>1000))throw Error('壁纸数量超出范围');
  if(capabilities.includes('storage.book')&&(!Number.isSafeInteger(form.bookSlots)||form.bookSlots<1||form.bookSlots>1000||!Number.isSafeInteger(form.maxBookBytes)||form.maxBookBytes<1||form.maxBookBytes>15*1024*1024))throw Error('书籍配置超出范围');
  const value={name:form.name,description:form.description,icon:form.icon,nativeCategories:form.nativeCategories,featured:form.featured,published:form.published,sortOrder:form.sortOrder,...(form.mediaText!==editing.value.media.join('\n')?{media:form.mediaText.split('\n').map(value=>value.trim()).filter(Boolean)}:{}),...(capabilities.includes('storage.wallpaper')?{wallpaperSlots:form.wallpaperSlots,expectedSettingsRevision:editing.value.settingsRevision}:{}),...(capabilities.includes('storage.book')?{bookSlots:form.bookSlots,maxBookBytes:form.maxBookBytes,expectedSettingsRevision:editing.value.settingsRevision}:{})};
  await ddli('/dtab/admin/apps/'+encodeURIComponent(editing.value.key),'PUT',value);dialog.value=false;message.success('已保存');await refresh();
 }catch(e){const text=e instanceof Error?e.message:'保存失败';if(dialog.value)dialogError.value=text;else error.value=text;}finally{busy.value=false;}
}
async function toggle(row:App,field:'published'|'featured'){await run(async()=>{await ddli('/dtab/admin/apps/'+encodeURIComponent(row.key),'PUT',{...payload(row),[field]:!row[field]});await refresh();message.success(field==='published'?(row.published?'已下架，个人桌面不受影响':'已上架'):(row.featured?'已取消精选':'已设为精选'));});}
async function confirmRemove(){
 if(busy.value||!deleting.value)return;const row=deleting.value;busy.value=true;error.value='';dialogError.value='';
 try{await ddli('/dtab/admin/apps/'+encodeURIComponent(row.key),'DELETE');deleting.value=null;message.success('应用已删除');await refresh();}catch(e){const text=e instanceof Error?e.message:'删除失败';if(deleting.value)dialogError.value=text;else error.value=text;}finally{busy.value=false;}
}
onMounted(load);
</script>
<template>
 <Page title="应用管理">
  <Alert v-if="error" :message="error" type="error" show-icon class="mb-4" />
 <div class="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
  <div class="bg-card rounded-lg border p-4"><div class="text-sm text-muted-foreground">应用总数</div><div class="mt-1 font-mono text-2xl font-semibold tabular-nums">{{summary?.total??'—'}}</div></div>
  <div class="bg-card rounded-lg border p-4"><div class="text-sm text-muted-foreground">已上架</div><div class="mt-1 font-mono text-2xl font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">{{summary?.published??'—'}}</div></div>
  <div class="bg-card rounded-lg border p-4"><div class="text-sm text-muted-foreground">已下架</div><div class="mt-1 font-mono text-2xl font-semibold tabular-nums">{{summary?.unpublished??'—'}}</div></div>
 </div>
 <div class="bg-card min-w-0 max-w-full rounded-lg p-6">
  <div class="mb-4 flex flex-wrap gap-3">
   <Input v-model:value="filters.q" aria-label="应用关键词" placeholder="名称、标识或简介" :maxlength="120" :disabled="busy" class="!w-64" allow-clear @press-enter="search" />
   <Select v-model:value="filters.category" aria-label="分类" :disabled="busy" :options="[{label:'全部分类',value:''},...categories]" class="w-36" />
   <Select v-model:value="filters.status" aria-label="上架状态" :disabled="busy" :options="[{label:'全部状态',value:'all'},{label:'已上架',value:'published'},{label:'已下架',value:'unpublished'}]" class="w-32" />
   <Select v-model:value="filters.featured" aria-label="精选状态" :disabled="busy" :options="[{label:'全部精选',value:'all'},{label:'精选',value:'yes'},{label:'非精选',value:'no'}]" class="w-32" />
   <Select v-model:value="filters.sort" aria-label="排序" :disabled="busy" :options="[{label:'最新',value:'latest'},{label:'热门',value:'hot'},{label:'好评',value:'rated'}]" class="w-28" />
   <Button type="primary" :disabled="busy" @click="search">查询</Button><Button :disabled="busy" @click="reset">重置</Button><Button :loading="busy" @click="load">刷新</Button>
  </div>
  <Table size="middle" :data-source="rows" :columns="columns" row-key="key" :loading="busy" :scroll="{x:1350}" :pagination="{current:page,pageSize,total,showSizeChanger:true,pageSizeOptions:['20','50','100'],disabled:busy,showTotal:(count:number)=>'共 '+count+' 条'}" @change="changePage">
   <template #bodyCell="{column,record}">
    <div v-if="column.key==='name'" class="flex items-center gap-2.5"><img v-if="record.icon" :src="record.icon" alt="" class="h-10 w-10 shrink-0 rounded-lg object-cover" /><div class="min-w-0"><div class="truncate font-medium" :title="record.name">{{record.name}}</div><div class="truncate text-xs text-muted-foreground" :title="record.description">{{record.description||'—'}}</div></div></div>
    <span v-else-if="column.key==='category'" :title="categoryName(record.tags)">{{categoryName(record.tags)}}</span>
    <span v-else-if="column.key==='identifier'" class="font-mono text-xs" :title="record.component||''">{{record.component||'—'}}</span>
    <Tag v-else-if="column.key==='requiresLogin'" :color="record.requiresLogin?'processing':'default'">{{record.requiresLogin?'需要登录':'无需登录'}}</Tag>
    <Tag v-else-if="column.key==='featured'" :color="record.featured?'gold':'default'">{{record.featured?'精选':'常规'}}</Tag>
    <Tag v-else-if="column.key==='published'" :color="record.published?'success':'default'">{{record.published?'已上架':'已下架'}}</Tag>
    <span v-else-if="column.key==='stats'" class="font-mono text-xs tabular-nums">{{record.stats.adds}} 次 / {{record.stats.ratingCount}} 评 {{Number(record.stats.ratingAverage).toFixed(1)}}</span>
    <div v-else-if="column.key==='actions'" class="flex flex-wrap gap-1.5"><Button size="small" :disabled="busy" @click="open(record as App)">编辑</Button><Button size="small" :disabled="busy" @click="toggle(record as App,'published')">{{record.published?'下架':'上架'}}</Button><Button size="small" :disabled="busy" @click="toggle(record as App,'featured')">{{record.featured?'取消精选':'精选'}}</Button><Button size="small" danger :disabled="busy" @click="deleting=record as App;dialogError=''">删除</Button></div>
   </template>
  </Table>
  </div>
  <Modal destroy-on-close :open="dialog" :title="(editing?.name||'应用')+' · 后台配置'" :confirm-loading="busy" :ok-button-props="{disabled:configBusy}" :cancel-button-props="{disabled:locked}" :closable="!locked" :keyboard="!locked" :mask-closable="false" width="640px" @ok="save" @cancel="!locked&&(dialog=false)">
   <div class="space-y-4">
    <Alert v-if="dialogError" :message="dialogError" type="error" show-icon />
   <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
    <div><label class="mb-1 block text-sm font-medium">名称</label><Input v-model:value="form.name" aria-label="名称" :disabled="busy" /></div>
    <div><label class="mb-1 block text-sm font-medium">组件标识</label><Input :value="editing?.component||'—'" class="font-mono" readonly /></div>
   </div>
   <div><label class="mb-1 block text-sm font-medium">简介</label><Input.TextArea v-model:value="form.description" aria-label="简介" :disabled="busy" :rows="2" /></div>
   <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
    <div><label class="mb-1 block text-sm font-medium">图标地址</label><Input v-model:value="form.icon" aria-label="图标地址" :disabled="busy" /></div>
    <div><label class="mb-1 block text-sm font-medium">分类</label><Select v-model:value="form.nativeCategories" aria-label="分类" mode="multiple" :options="nativeCategories" :disabled="busy" class="w-full" /></div>
   </div>
   <div>
    <div class="mb-1 text-sm font-medium">封面预览</div>
    <div class="relative aspect-video overflow-hidden rounded-lg border" :style="{background:previewBackground}"><img v-if="previewCover" :key="previewCover" :src="previewCover" alt="" class="h-full w-full object-contain" @error="failCover" /></div>
   </div>
   <div><label class="mb-1 block text-sm font-medium">预览图片地址</label><Input.TextArea v-model:value="form.mediaText" aria-label="预览图片地址" placeholder="每行一个图片或视频地址" :disabled="busy" :rows="3" /></div>
   <div v-if="editing?.capabilities.includes('storage.wallpaper')" class="grid grid-cols-1 gap-4 sm:grid-cols-2">
    <div><label for="app-wallpaper-slots" class="mb-1 block text-sm font-medium">壁纸数量</label><InputNumber id="app-wallpaper-slots" v-model:value="form.wallpaperSlots" :min="1" :max="1000" :precision="0" :disabled="busy" class="!w-full" /></div>
   </div>
   <div v-if="editing?.capabilities.includes('storage.book')" class="grid grid-cols-1 gap-4 sm:grid-cols-2">
    <div><label for="app-book-slots" class="mb-1 block text-sm font-medium">书籍数量</label><InputNumber id="app-book-slots" v-model:value="form.bookSlots" :min="1" :max="1000" :precision="0" :disabled="busy" class="!w-full" /></div>
    <div><label for="app-book-bytes" class="mb-1 block text-sm font-medium">书籍大小（字节）</label><InputNumber id="app-book-bytes" v-model:value="form.maxBookBytes" :min="1" :max="15*1024*1024" :step="1" :precision="0" :disabled="busy" class="!w-full" /></div>
   </div>
   <div class="grid grid-cols-1 gap-4 rounded-lg border p-3 sm:grid-cols-2">
    <div><label class="mb-1 block text-sm font-medium">排序</label><InputNumber v-model:value="form.sortOrder" aria-label="排序" :precision="0" :disabled="busy" class="!w-full" /></div>
    <div class="flex items-center justify-between sm:pt-6"><span class="text-sm font-medium">登录要求</span><Tag :color="editing?.requiresLogin?'processing':'default'">{{editing?.requiresLogin?'需要登录':'无需登录'}}</Tag></div>
    <div class="flex items-center justify-between"><span class="text-sm font-medium">精选</span><Switch v-model:checked="form.featured" aria-label="精选" :disabled="busy" /></div>
    <div class="flex items-center justify-between"><span class="text-sm font-medium">上架</span><Switch v-model:checked="form.published" aria-label="上架" :disabled="busy" /></div>
   </div>
   <AppStorageSettings v-if="dialog&&editing?.capabilities.includes('storage.media')&&editing.component" :key="editing.key" :app-id="editing.component" />
   <GallerySettings v-if="dialog&&editing?.capabilities.includes('gallery.manage')" :disabled="busy" @busy-change="configBusy=$event" />
  </div>
 </Modal>
 <Modal :open="!!deleting" :title="'删除 '+(deleting?.name||'')" ok-text="删除" cancel-text="取消" :ok-button-props="{danger:true}" :confirm-loading="busy" :cancel-button-props="{disabled:busy}" :closable="!busy" :keyboard="!busy" :mask-closable="false" @ok="confirmRemove" @cancel="!busy&&(deleting=null)"><Alert v-if="dialogError" :message="dialogError" type="error" show-icon /></Modal>
</Page>
</template>
