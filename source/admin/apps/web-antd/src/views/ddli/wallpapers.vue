<script setup lang="ts">
import {onMounted,reactive,ref} from 'vue';
import {Page} from '@vben/common-ui';
import {Alert,Button,Input,Modal,Select,Switch,Table,Tag,message} from 'ant-design-vue';
import {ddli} from '#/api/ddli';
type Wallpaper={id:string;name:string;raw:string;thumb:string;categories:string[];hotRank:number|null;published:boolean};
const rows=ref<Wallpaper[]>([]),busy=ref(false),error=ref(''),modalError=ref(''),dialog=ref(false),editing=ref('');
const failedPreviews=ref<Record<string,string>>({});
const defaults=()=>({q:'',category:'',status:'all'});
const filters=reactive(defaults()),applied=reactive(defaults());
const page=ref(1),pageSize=ref(20),total=ref(0);
const blank=()=>({name:'',raw:'',thumb:'',categories:[] as string[],published:false});
const form=reactive(blank());
const categories=[['自然','nature'],['动漫','acg'],['艺术','art'],['建筑','architecture'],['生命','life'],['纹理','geometry'],['人物','people'],['其他','other']].map(([label,value])=>({label,value}));
const categoryName=(values:string[])=>values.length?values.map(v=>categories.find(c=>c.value===v)?.label||v).join('、'):'仅全部';
const columns=[{title:'壁纸名称',dataIndex:'name',width:220,ellipsis:true},{title:'预览',key:'preview',width:140},{title:'分类',key:'category',width:180},{title:'原版最热排名',key:'hotRank',width:160},{title:'状态',key:'published',width:100},{title:'操作',key:'actions',width:220}];
async function run(fn:()=>Promise<void>,targetError=error){if(busy.value)return;busy.value=true;targetError.value='';try{await fn();}catch(e){targetError.value=e instanceof Error?e.message:'操作失败';}finally{busy.value=false;}}
async function refresh(){
 const params=new URLSearchParams({...applied,page:String(page.value),pageSize:String(pageSize.value)});
 const result=await ddli<{items:Wallpaper[];total:number;page:number;pageSize:number}>('/dtab/admin/wallpapers?'+params);
 rows.value=result.items;failedPreviews.value={};total.value=result.total;page.value=result.page;pageSize.value=result.pageSize;
}
const load=()=>run(refresh);
function search(){if(busy.value)return;Object.assign(applied,filters);page.value=1;void load();}
function reset(){if(busy.value)return;Object.assign(filters,defaults());search();}
function changePage(value:{current?:number;pageSize?:number}){
 if(busy.value)return;
 const size=value.pageSize||20;page.value=size===pageSize.value?value.current||1:1;pageSize.value=size;void load();
}
function open(row?:Wallpaper){editing.value=row?.id||'';modalError.value='';Object.assign(form,blank(),row?{name:row.name,raw:row.raw,thumb:row.thumb,categories:[...row.categories],published:row.published}:{});dialog.value=true;}
async function save(){await run(async()=>{
 if(!form.raw.trim())throw Error('请填写大图地址');
 for(const [label,value] of [['大图地址',form.raw],['缩略图地址',form.thumb]])if(value){try{const url=new URL(value);if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error();}catch{throw Error(label+'请填写完整的 http 或 https 地址');}}
 await ddli('/dtab/admin/wallpapers'+(editing.value?'/'+editing.value:''),editing.value?'PUT':'POST',{...form});dialog.value=false;await refresh();message.success('壁纸已保存');
},modalError);}
async function toggle(row:Wallpaper){await run(async()=>{const {id,name,raw,thumb,categories}=row;const value={name,raw,thumb,categories};await ddli('/dtab/admin/wallpapers/'+id,'PUT',{...value,published:!row.published});await refresh();message.success(row.published?'已下架，用户当前壁纸和收藏不受影响':'已上架');});}
const deleting=ref<Wallpaper|null>(null);
function remove(row:Wallpaper){modalError.value='';deleting.value=row;}
async function confirmRemove(){
 if(busy.value||!deleting.value)return;
 const row=deleting.value;busy.value=true;error.value='';
 try{await ddli('/dtab/admin/wallpapers/'+encodeURIComponent(row.id),'DELETE');await refresh();deleting.value=null;message.success('壁纸已删除');}
 catch(e){modalError.value=e instanceof Error?e.message:'删除失败';message.error(modalError.value);}
 finally{busy.value=false;}
}
onMounted(load);
</script>
<template>
 <Page title="公共壁纸" description="只管理原版官方静态壁纸目录；不修改个人壁纸、收藏或其他壁纸来源。">
  <Alert v-if="error" :message="error" type="error" show-icon class="mb-4" />
  <div class="bg-card rounded-lg p-6">
   <div class="mb-4 flex flex-wrap gap-3">
    <Input v-model:value="filters.q" aria-label="壁纸关键词" placeholder="名称、ID 或大图地址" :maxlength="120" :disabled="busy" class="!w-64" allow-clear @press-enter="search" />
    <Select v-model:value="filters.category" aria-label="壁纸分类筛选" :disabled="busy" :options="[{label:'全部分类',value:''},...categories]" class="w-52" />
    <Select v-model:value="filters.status" aria-label="壁纸上架状态" :disabled="busy" :options="[{label:'全部状态',value:'all'},{label:'已上架',value:'published'},{label:'已下架',value:'unpublished'}]" class="w-32" />
    <Button type="primary" :disabled="busy" @click="search">查询</Button><Button :disabled="busy" @click="reset">重置</Button>
    <Button :loading="busy" @click="load">刷新</Button><Button type="primary" :disabled="busy" @click="open()">添加壁纸</Button>
   </div>
  <p class="mb-4 text-sm text-muted-foreground">分类可多选；不选分类仅在“全部”显示。最新按首次上架顺序，迁入内容保留原版顺序；最热为原版排名快照，新壁纸排在其后，不统计使用量。下架不改个人数据。</p>
  <Table size="middle" :data-source="rows" :columns="columns" row-key="id" :loading="busy" :scroll="{x:1020}" :pagination="{current:page,pageSize,total,showSizeChanger:true,pageSizeOptions:['20','50','100'],disabled:busy,showTotal:(count:number)=>'共 '+count+' 条'}" @change="changePage">
   <template #bodyCell="{column,record}">
    <template v-if="column.key==='preview'"><div v-if="failedPreviews[record.id]===(record.thumb||record.raw)" class="flex h-16 w-28 items-center justify-center rounded border px-2 text-center text-xs text-muted-foreground" role="img" :aria-label="`${record.name||('壁纸 '+record.id)}：预览加载失败`">预览加载失败</div><img v-else :src="record.thumb||record.raw" :alt="`${record.name||('壁纸 '+record.id)}的预览`" class="h-16 w-28 rounded border object-cover" loading="lazy" referrerpolicy="no-referrer" @error="failedPreviews[record.id]=record.thumb||record.raw" /></template>
    <div v-else-if="column.dataIndex==='name'"><div>{{record.name||('壁纸 '+record.id)}}</div><div class="text-xs text-muted-foreground">ID：{{record.id}}</div></div>
    <span v-else-if="column.key==='hotRank'" class="font-mono text-xs tabular-nums">{{record.hotRank===null?'新增（排在原版之后）':record.hotRank+1}}</span>
    <template v-else-if="column.key==='category'">{{categoryName(record.categories)}}</template>
    <Tag v-else-if="column.key==='published'" :color="record.published?'success':'default'">{{record.published?'已上架':'已下架'}}</Tag>
    <div v-else-if="column.key==='actions'" class="flex flex-wrap gap-1.5"><Button size="small" :disabled="busy" @click="open(record as Wallpaper)">编辑</Button><Button size="small" :disabled="busy" @click="toggle(record as Wallpaper)">{{record.published?'下架':'上架'}}</Button><Button size="small" danger :disabled="busy" @click="remove(record as Wallpaper)">删除</Button></div>
   </template>
  </Table>
 </div>
 <Modal v-model:open="dialog" :title="editing?'编辑壁纸':'添加壁纸'" :confirm-loading="busy" :mask-closable="false" @ok="save" @cancel="!busy&&(modalError='')">
  <Alert v-if="modalError" :message="modalError" type="error" show-icon class="mb-4" />
  <div class="space-y-3">
   <div><label for="wp-name" class="mb-1 block text-sm font-medium">壁纸名称（可选）</label><Input id="wp-name" v-model:value="form.name" :maxlength="160" /></div>
   <div><label for="wp-raw" class="mb-1 block text-sm font-medium">大图地址</label><Input id="wp-raw" v-model:value="form.raw" placeholder="https://example.com/" :maxlength="2048" /></div>
   <div><label for="wp-thumb" class="mb-1 block text-sm font-medium">缩略图地址（可选）</label><Input id="wp-thumb" v-model:value="form.thumb" placeholder="https://example.com/icon.png" :maxlength="2048" /></div>
   <div><label for="wp-cat" class="mb-1 block text-sm font-medium">分类（可多选）</label><Select id="wp-cat" v-model:value="form.categories" mode="multiple" :options="categories" class="w-full" /></div>
   <img v-if="form.raw" :src="form.thumb||form.raw" alt="编辑预览" class="max-h-40 max-w-full rounded-lg border object-contain" referrerpolicy="no-referrer" />
   <div class="flex items-center justify-between pt-1"><label for="wp-pub" class="text-sm font-medium">上架</label><Switch id="wp-pub" v-model:checked="form.published" /></div>
  </div>
 </Modal>
 <Modal :open="!!deleting" :title="'删除壁纸 '+(deleting?.name||('壁纸 '+(deleting?.id||'')))+'？'" ok-text="删除" cancel-text="取消" :ok-button-props="{danger:true}" :confirm-loading="busy" :cancel-button-props="{disabled:busy}" :closable="!busy" :keyboard="!busy" :mask-closable="false" @ok="confirmRemove" @cancel="!busy&&(deleting=null,modalError='')"><Alert v-if="modalError" :message="modalError" type="error" show-icon class="mb-3" /><p class="m-0">将从公共目录永久移除该壁纸，不修改已保存的个人桌面。此操作不可撤销。</p></Modal>
</Page>
</template>
