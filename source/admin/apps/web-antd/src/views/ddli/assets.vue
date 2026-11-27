<script setup lang="ts">
import {computed,onMounted,reactive,ref} from 'vue';
import {Page} from '@vben/common-ui';
import {Alert,Button,Image,Input,Modal,Segmented,Select,Table,Tabs,TabPane,Tag,message} from 'ant-design-vue';
import {ddli} from '#/api/ddli';
import AssetSettings from './asset-settings.vue';
import ImgbedFiles from './imgbed-files.vue';
import StorageService from './storage-service.vue';

type Asset={id:string;name:string;purpose:string;size:number;url:string;thumbUrl:string;createdAt:string;inUse:boolean;references:string[];status:string;ownerId:string|number;username:string;channel:string;channelName:string;remotePath:string};
type RemoteFile={remotePath:string;name:string;url:string;size:number;channel:string;channelName:string;ownerId?:string|number;assetId?:string;createdAt:string};
type Upload={id:string;ownerId:string|number;username:string;originalName:string;thumbName:string;originalPath:string;thumbPath:string;reservedBytes:number;status:string;createdAt:string};
type AssetResult={items:Asset[];total:number;page:number;pageSize:number;enabled:boolean};
type RemoteResult={items:RemoteFile[];total:number;start:number;count:number;enabled:boolean};
type UploadResult={items:Upload[];total:number;page:number;pageSize:number;enabled:boolean};
type CleanupResult={cleaned:boolean;unresolved:string[]};
type DeleteResult={id:string;remoteDeleted:false};
const section=ref('files'),fileSource=ref('imgbed'),serviceSource=ref('service');
const tab=computed(()=>section.value==='files'?fileSource.value:section.value==='service'?serviceSource.value:'uploads');
const busy=ref(false),childBusy=ref(false),error=ref('');
const locked=computed(()=>busy.value||childBusy.value);
const fileSources=[{label:'扩展存储',value:'imgbed'},{label:'R2 文件',value:'remote'},{label:'用户素材',value:'assets'}];
const serviceSources=[{label:'扩展存储',value:'service'},{label:'系统 R2',value:'settings'}];
const rows=ref<Asset[]>([]),remoteRows=ref<RemoteFile[]>([]),total=ref(0),remoteTotal=ref(0);
const page=ref(1),pageSize=ref(50),remotePage=ref(1),remoteSize=ref(50);
const uploadRows=ref<Upload[]>([]),uploadTotal=ref(0),uploadPage=ref(1),uploadSize=ref(50),unresolved=ref<string[]>([]),unresolvedRetained=ref(true);
const filters=reactive({owner:'',search:'',purpose:''}),applied=reactive({...filters});
const remoteSearch=ref(''),remoteApplied=ref('');
const purposes=[{label:'全部用途',value:''},{label:'壁纸',value:'wallpaper'},{label:'图标',value:'icon'},{label:'组件',value:'component'}];
const columns=[{title:'用户',key:'owner'},{title:'文件',key:'file'},{title:'大小',key:'size'},{title:'用途',key:'purpose'},{title:'引用状态',key:'references'},{title:'渠道',key:'channel'},{title:'日期',key:'createdAt'},{title:'操作',key:'actions'}];
const remoteColumns=[{title:'文件',key:'file'},{title:'大小',key:'size'},{title:'关联',key:'owner'},{title:'渠道',key:'channel'},{title:'日期',key:'createdAt'}];
const uploadColumns=[{title:'用户',key:'owner'},{title:'文件及路径',key:'files'},{title:'预留大小',key:'size'},{title:'状态',dataIndex:'status'},{title:'创建时间',key:'createdAt'},{title:'操作',key:'actions'}];
const size=(bytes:number)=>!Number.isFinite(bytes)?'—':bytes<1024?bytes+' B':bytes<1048576?(bytes/1024).toFixed(1)+' KB':bytes<1073741824?(bytes/1048576).toFixed(1)+' MB':(bytes/1073741824).toFixed(1)+' GB';
const time=(value:string|number|null)=>{if(value==null||value==='')return '—';const date=new Date(value);return Number.isNaN(date.getTime())?String(value):date.toLocaleString('zh-CN',{hour12:false});};
const purposeName=(value:string)=>purposes.find(item=>item.value===value)?.label||value||'—';
const uploadStatusLabel=(value:string)=>({uploading:'上传中',cleanup:'待清理',completed:'已完成',failed:'失败',released:'已释放'}[value]||value||'—');
const uploadStatusColor=(value:string)=>({uploading:'processing',cleanup:'warning',completed:'success',failed:'error',released:'default'}[value]||'default');
// Only permit ordinary web URLs; never hand a script or credential-bearing URL to the browser.
function safeUrl(value:string){if(!value||!value.trim())return '';try{const url=new URL(value,window.location.origin);return ['http:','https:'].includes(url.protocol)&&!url.username&&!url.password?url.href:'';}catch{return '';}}
async function refresh(){
 if(['settings','imgbed','service'].includes(tab.value))return;
 if(tab.value==='assets'){
  const params=new URLSearchParams({...applied,page:String(page.value),pageSize:String(pageSize.value)});
  const result=await ddli<AssetResult>('/dtab/admin/assets?'+params);
  rows.value=result.items;total.value=result.total;page.value=result.page;pageSize.value=result.pageSize;
 }else if(tab.value==='remote'){
  const params=new URLSearchParams({start:String((remotePage.value-1)*remoteSize.value),count:String(remoteSize.value),search:remoteApplied.value});
  const result=await ddli<RemoteResult>('/dtab/admin/assets/remote?'+params);
  remoteRows.value=result.items;remoteTotal.value=result.total;
 }else{
  const params=new URLSearchParams({page:String(uploadPage.value),pageSize:String(uploadSize.value)});
  const result=await ddli<UploadResult>('/dtab/admin/assets/uploads?'+params);
  uploadRows.value=result.items;uploadTotal.value=result.total;uploadPage.value=result.page;uploadSize.value=result.pageSize;
 }
}
async function load(){if(busy.value)return;busy.value=true;error.value='';try{await refresh();}catch(e){error.value=e instanceof Error?e.message:'素材列表读取失败';}finally{busy.value=false;}}
function search(){if(busy.value)return;if(tab.value==='assets'){Object.assign(applied,filters);page.value=1;}else{remoteApplied.value=remoteSearch.value;remotePage.value=1;}void load();}
function reset(){if(busy.value)return;if(tab.value==='assets')Object.assign(filters,{owner:'',search:'',purpose:''});else remoteSearch.value='';search();}
function changeSection(value:string|number){if(locked.value)return;section.value=String(value);error.value='';void load();}
function changeSource(value:string|number){if(locked.value)return;if(section.value==='files')fileSource.value=String(value);else serviceSource.value=String(value);error.value='';void load();}
function changePage(value:{current?:number;pageSize?:number}){if(busy.value)return;const current=value.current||1;if(tab.value==='assets'){const next=value.pageSize||50;page.value=next===pageSize.value?current:1;pageSize.value=next;}else if(tab.value==='remote'){const next=value.pageSize||50;remotePage.value=next===remoteSize.value?current:1;remoteSize.value=next;}else{const next=value.pageSize||50;uploadPage.value=next===uploadSize.value?current:1;uploadSize.value=next;}void load();}
const deleting=ref<Asset|null>(null);
function remove(row:Asset){if(!busy.value&&!row.inUse)deleting.value=row;}
async function confirmRemove(){
 if(busy.value||!deleting.value)return;
 const row=deleting.value;busy.value=true;error.value='';
 try{
  await ddli<DeleteResult>('/dtab/admin/assets/'+encodeURIComponent(row.id),'DELETE');
  deleting.value=null;
  message.success('素材已从用户列表移除，原文件留存');
  try{await refresh();}catch(e){error.value='删除成功，但列表刷新失败：'+(e instanceof Error?e.message:'请求失败');}
 }catch(e){const conflict=typeof e==='object'&&e!==null&&'status' in e&&e.status===409;error.value=conflict?'素材正在使用，不能删除。请查看引用位置。':e instanceof Error?e.message:'删除失败';message.error(error.value);if(conflict){deleting.value=null;try{await refresh();}catch{/* 保留删除冲突提示，用户可手动刷新。 */}}}
 finally{busy.value=false;}
}
const cleanupTarget=ref<Upload|null>(null),confirmMissing=ref(false);
function canCleanup(row:Upload){const created=Date.parse(row.createdAt);return ['cleanup','uploading'].includes(row.status)&&Number.isFinite(created)&&Date.now()-created>=5*60*1000;}
function requestCleanup(row:Upload,force:boolean){if(busy.value||!canCleanup(row))return;cleanupTarget.value=row;confirmMissing.value=force;}
async function cleanupUpload(){
 if(busy.value||!cleanupTarget.value)return;
 const row=cleanupTarget.value;busy.value=true;error.value='';unresolved.value=[];
 try{
  const result=await ddli<CleanupResult>('/dtab/admin/assets/uploads/'+encodeURIComponent(row.id)+'/cleanup','POST',{confirmMissing:confirmMissing.value});
  cleanupTarget.value=null;unresolved.value=result.unresolved||[];unresolvedRetained.value=!result.cleaned;
  if(result.cleaned)message.success('清理事务已完成');else message.warning('仍有文件未定位，预留额度保留');
  try{await refresh();}catch(e){error.value='清理请求已完成，但列表刷新失败：'+(e instanceof Error?e.message:'请求失败');}
 }catch(e){error.value=e instanceof Error?e.message:'清理请求失败';message.error(error.value);}
 finally{busy.value=false;}
}
const bookCleanupOpen=ref(false);
async function cleanupBooks(){
 if(busy.value||!bookCleanupOpen.value)return;
 busy.value=true;error.value='';
 try{
  const result=await ddli<{cleaned:number}>('/dtab/admin/reader/cleanup','POST',{});
  bookCleanupOpen.value=false;
  message.success(`已清理 ${result.cleaned} 条失败或过期的书籍上传记录`);
 }catch(e){error.value=e instanceof Error?e.message:'书籍上传清理失败';message.error(error.value);}
 finally{busy.value=false;}
}
onMounted(load);
</script>
<template>
 <Page title="存储管理">
  <Alert v-if="error" :message="error" type="error" show-icon class="mb-4" />
  <div class="bg-card rounded-lg p-4 md:p-6">
   <Tabs :active-key="section" @change="changeSection">
    <TabPane key="files" tab="文件管理" :disabled="locked" />
    <TabPane key="service" tab="存储服务" :disabled="locked" />
    <TabPane key="cleanup" tab="上传清理" :disabled="locked" />
   </Tabs>
   <div v-if="section==='files'" class="mb-4 overflow-x-auto"><Segmented :value="fileSource" :options="fileSources" :disabled="locked" aria-label="文件来源" @change="changeSource" /></div>
   <div v-else-if="section==='service'" class="mb-4 overflow-x-auto"><Segmented :value="serviceSource" :options="serviceSources" :disabled="locked" aria-label="存储服务类型" @change="changeSource" /></div>
   <ImgbedFiles v-if="tab==='imgbed'" @busy-change="childBusy=$event" />
   <StorageService v-else-if="tab==='service'" @busy-change="childBusy=$event" />
   <AssetSettings v-else-if="tab==='settings'" @busy-change="childBusy=$event" />
   <template v-else>
    <div class="mb-4 flex flex-wrap gap-3">
     <template v-if="tab==='assets'">
      <Input v-model:value="filters.owner" aria-label="用户筛选" placeholder="用户" :disabled="busy" class="!w-44" allow-clear @press-enter="search" />
      <Input v-model:value="filters.search" aria-label="素材名称筛选" placeholder="素材名称" :disabled="busy" class="!w-56" allow-clear @press-enter="search" />
      <Select v-model:value="filters.purpose" aria-label="用途筛选" :disabled="busy" :options="purposes" class="w-36" />
     </template>
     <Input v-else-if="tab==='remote'" v-model:value="remoteSearch" aria-label="远端文件搜索" placeholder="文件名或路径" :disabled="busy" class="!w-56" allow-clear @press-enter="search" />
     <template v-if="tab!=='uploads'"><Button type="primary" :disabled="busy" @click="search">查询</Button><Button :disabled="busy" @click="reset">重置</Button></template><Button :loading="busy" @click="load">刷新</Button>
     <template v-if="tab==='uploads'"><span class="flex-1" /><Button danger :disabled="busy" @click="bookCleanupOpen=true">清理失败的书籍上传</Button></template>
    </div>
    <Alert v-if="tab==='uploads' && unresolved.length" type="warning" show-icon class="mb-4" :message="unresolvedRetained?'以下文件未定位；预留额度保留，请人工核对。':'以下文件未定位；预留额度已释放。'" :description="unresolved.join('、')" />
   <Table v-if="tab==='assets'" size="middle" :data-source="rows" :columns="columns" row-key="id" :loading="busy" :scroll="{x:1100}" :pagination="{current:page,pageSize,total,showSizeChanger:true,pageSizeOptions:['20','50','100'],disabled:busy,showTotal:(count:number)=>'共 '+count+' 条'}" @change="changePage">
    <template #bodyCell="{column,record}">
     <template v-if="column.key==='owner'"><span>{{record.username||'—'}}</span><span class="ml-1 font-mono text-xs text-muted-foreground">({{record.ownerId}})</span></template>
     <div v-else-if="column.key==='file'" class="flex items-center gap-3"><Image v-if="safeUrl(record.thumbUrl||record.url)" :src="safeUrl(record.thumbUrl||record.url)" :preview="safeUrl(record.url)?{src:safeUrl(record.url)}:false" :width="64" :height="48" class="rounded border object-cover" referrerpolicy="no-referrer" /><span class="break-all">{{record.name}}</span></div>
     <span v-else-if="column.key==='size'" class="font-mono text-xs tabular-nums">{{size(record.size)}}</span>
     <Tag v-else-if="column.key==='purpose'" color="default">{{purposeName(record.purpose)}}</Tag>
     <div v-else-if="column.key==='references'" class="space-y-1"><Tag :color="record.inUse?'processing':'default'">{{record.inUse?'使用中':'未使用'}}</Tag><div v-if="record.references?.length" class="text-xs text-muted-foreground">{{record.references.join('、')}}</div></div>
     <template v-else-if="column.key==='channel'">{{record.channelName||record.channel||'—'}}</template>
     <span v-else-if="column.key==='createdAt'" class="font-mono text-xs tabular-nums">{{time(record.createdAt)}}</span>
     <Button v-else-if="column.key==='actions'" size="small" danger :disabled="busy||record.inUse" :title="record.inUse?'素材正在使用，不能删除':''" @click="remove(record as Asset)">删除</Button>
    </template>
   </Table>
   <Table v-else-if="tab==='remote'" size="middle" :data-source="remoteRows" :columns="remoteColumns" :row-key="(row:RemoteFile)=>row.remotePath" :loading="busy" :scroll="{x:900}" :pagination="{current:remotePage,pageSize:remoteSize,total:remoteTotal,showSizeChanger:true,pageSizeOptions:['20','50','100'],disabled:busy,showTotal:(count:number)=>'共 '+count+' 条'}" @change="changePage">
    <template #bodyCell="{column,record}">
     <div v-if="column.key==='file'" class="flex items-center gap-3"><Image v-if="safeUrl(record.url)" :src="safeUrl(record.url)" :width="64" :height="48" class="rounded border object-cover" referrerpolicy="no-referrer" /><div class="min-w-0"><div class="break-all font-medium">{{record.name}}</div><div class="break-all font-mono text-xs text-muted-foreground">{{record.remotePath}}</div></div></div>
     <span v-else-if="column.key==='size'" class="font-mono text-xs tabular-nums">{{size(record.size)}}</span>
     <template v-else-if="column.key==='owner'">
      <Tag v-if="record.assetId" color="success">已关联 {{record.assetId}}</Tag>
      <Tag v-else color="default">未关联</Tag>
      <span v-if="record.ownerId!=null" class="ml-1 font-mono text-xs text-muted-foreground">用户 {{record.ownerId}}</span>
     </template>
     <template v-else-if="column.key==='channel'">{{record.channelName||record.channel||'—'}}</template>
     <span v-else-if="column.key==='createdAt'" class="font-mono text-xs tabular-nums">{{time(record.createdAt)}}</span>
    </template>
   </Table>
   <Table v-else size="middle" :data-source="uploadRows" :columns="uploadColumns" row-key="id" :loading="busy" :scroll="{x:1100}" :pagination="{current:uploadPage,pageSize:uploadSize,total:uploadTotal,showSizeChanger:true,pageSizeOptions:['20','50','100'],disabled:busy,showTotal:(count:number)=>'共 '+count+' 条'}" @change="changePage">
    <template #bodyCell="{column,record}">
     <template v-if="column.key==='owner'"><span>{{record.username||'—'}}</span><span class="ml-1 font-mono text-xs text-muted-foreground">({{record.ownerId}})</span></template>
     <div v-else-if="column.key==='files'" class="space-y-0.5 text-xs"><div>原图：{{record.originalName||'—'}} <span class="font-mono text-muted-foreground">{{record.originalPath||''}}</span></div><div>缩略图：{{record.thumbName||'—'}} <span class="font-mono text-muted-foreground">{{record.thumbPath||''}}</span></div></div>
     <span v-else-if="column.key==='size'" class="font-mono text-xs tabular-nums">{{size(record.reservedBytes)}}</span>
     <Tag v-else-if="column.dataIndex==='status'" :color="uploadStatusColor(record.status)">{{uploadStatusLabel(record.status)}}</Tag>
     <span v-else-if="column.key==='createdAt'" class="font-mono text-xs tabular-nums">{{time(record.createdAt)}}</span>
     <div v-else-if="column.key==='actions'" class="flex flex-wrap gap-2"><Button size="small" :disabled="busy||!canCleanup(record as Upload)" @click="requestCleanup(record as Upload,false)">重试清理</Button><Button size="small" danger :disabled="busy||!canCleanup(record as Upload)" @click="requestCleanup(record as Upload,true)">人工核对后释放预留</Button></div>
    </template>
   </Table>
  </template>
 </div>
 <Modal :open="bookCleanupOpen" title="确认清理失败的书籍上传？" ok-text="确认清理" cancel-text="取消" :ok-button-props="{danger:true}" :confirm-loading="busy" :cancel-button-props="{disabled:busy}" :closable="!busy" :keyboard="!busy" :mask-closable="false" @ok="cleanupBooks" @cancel="!busy&&(bookCleanupOpen=false)">
  <p>将清理失败或过期的书籍上传记录，不会清理已成功上传且正在使用的书籍。</p>
  </Modal>
  <Modal :open="!!deleting" :title="'移除素材 '+(deleting?.name||'')+'？'" ok-text="移除" cancel-text="取消" :ok-button-props="{danger:true}" :confirm-loading="busy" :cancel-button-props="{disabled:busy}" :closable="!busy" :keyboard="!busy" :mask-closable="false" @ok="confirmRemove" @cancel="!busy&&(deleting=null)"><p>将从用户素材列表移除，原文件继续留存。使用中的素材不能移除。</p></Modal>
  <Modal :open="!!cleanupTarget" :title="confirmMissing?'确认释放预留额度？':'重试清理上传？'" :ok-text="confirmMissing?'确认释放':'重试清理'" cancel-text="取消" :ok-button-props="{danger:confirmMissing}" :confirm-loading="busy" :cancel-button-props="{disabled:busy}" :closable="!busy" :keyboard="!busy" :mask-closable="false" @ok="cleanupUpload" @cancel="!busy&&(cleanupTarget=null)">
   <p v-if="confirmMissing">此操作将按已人工核对文件不存在处理并释放预留额度，可能留下无法追踪的远端文件。未确认远端文件不存在请勿执行。</p>
   <p v-else>将重试清理失败上传；未定位的文件会列出，预留额度将保留。</p>
  </Modal>
 </Page>
</template>
