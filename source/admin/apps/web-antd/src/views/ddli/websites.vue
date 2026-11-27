<script setup lang="ts">
import {onMounted,reactive,ref} from 'vue';
import {Page} from '@vben/common-ui';
import {Alert,Button,Input,InputNumber,Modal,Select,Switch,Table,Tag,message} from 'ant-design-vue';
import {ddli} from '#/api/ddli';
type Website={id:string;name:string;url:string;icon:string;category:string;categories:string[];description:string;sortOrder:number;published:boolean};
const rows=ref<Website[]>([]),busy=ref(false),error=ref(''),modalError=ref(''),dialog=ref(false),editing=ref('');
const refreshNotice=ref('');
const defaults=()=>({q:'',category:'',status:'all'});
const filters=reactive(defaults()),applied=reactive(defaults());
const page=ref(1),pageSize=ref(20),total=ref(0);
const blank=()=>({name:'',url:'',icon:'',categories:['others'],description:'',sortOrder:100,published:false});
const form=reactive(blank());
const categories=[['浏览器','browser'],['AI','ai'],['应用','app'],['新闻','news'],['影音','music'],['科技','tech'],['图片','photos'],['效率','life'],['学习','education'],['游戏','entertainment'],['购物','shopping'],['社交','social'],['阅读','read'],['出行','sports'],['金融','finance'],['其他','others']].map(([label,value])=>({label,value}));
const categoryName=(values:string[])=>values.length?values.map(v=>categories.find(c=>c.value===v)?.label||v).join('、'):'仅热门';
const columns=[{title:'网站名称',dataIndex:'name',width:180,ellipsis:true},{title:'网址',dataIndex:'url',width:260,ellipsis:true},{title:'分类',key:'category',width:180},{title:'排序',dataIndex:'sortOrder',width:90,align:'right' as const},{title:'状态',key:'published',width:100},{title:'操作',key:'actions',width:220}];
async function run(fn:()=>Promise<void>,targetError=error){if(busy.value)return;busy.value=true;targetError.value='';try{await fn();}catch(e){targetError.value=e instanceof Error?e.message:'操作失败';}finally{busy.value=false;}}
async function refresh(){
 const params=new URLSearchParams({...applied,page:String(page.value),pageSize:String(pageSize.value)});
 const result=await ddli<{items:Website[];total:number;page:number;pageSize:number}>('/dtab/admin/websites?'+params);
 rows.value=result.items;total.value=result.total;page.value=result.page;pageSize.value=result.pageSize;
 refreshNotice.value='';
}
const load=()=>run(refresh);
async function refreshAfterWrite(result:string){
 error.value='';
 try{await refresh();message.success(result);}
 catch{refreshNotice.value=`${result}，但列表刷新失败。请点击「刷新」。`;}
}
function search(){if(busy.value)return;Object.assign(applied,filters);page.value=1;void load();}
function reset(){if(busy.value)return;Object.assign(filters,defaults());search();}
function changePage(value:{current?:number;pageSize?:number}){
 if(busy.value)return;
 const size=value.pageSize||20;page.value=size===pageSize.value?value.current||1:1;pageSize.value=size;void load();
}
function open(row?:Website){editing.value=row?.id||'';modalError.value='';Object.assign(form,blank(),row?{name:row.name,url:row.url,icon:row.icon,categories:[...row.categories],description:row.description,sortOrder:row.sortOrder,published:row.published}:{});dialog.value=true;}
async function save(){await run(async()=>{
 if(!form.name.trim()||!form.url.trim())throw Error('请填写网站名称和网址');
 for(const [label,value] of [['网址',form.url],['图标地址',form.icon]])if(value){try{const url=new URL(value);if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error();}catch{throw Error(label+'请填写完整的 http 或 https 地址');}}
 await ddli('/dtab/admin/websites'+(editing.value?'/'+editing.value:''),editing.value?'PUT':'POST',{...form});
 dialog.value=false;
 await refreshAfterWrite('网站已保存');
},modalError);}
async function toggle(row:Website){await run(async()=>{const {id,...value}=row;await ddli('/dtab/admin/websites/'+id,'PUT',{...value,published:!row.published});await refreshAfterWrite(row.published?'已下架，已添加的个人网址不受影响':'已上架');});}
const deleting=ref<Website|null>(null);
function remove(row:Website){modalError.value='';deleting.value=row;}
async function confirmRemove(){
 if(busy.value||!deleting.value)return;
 const row=deleting.value;busy.value=true;modalError.value='';
 try{await ddli('/dtab/admin/websites/'+encodeURIComponent(row.id),'DELETE');deleting.value=null;await refreshAfterWrite('网站已删除');}
 catch(e){modalError.value=e instanceof Error?e.message:'删除失败';}
 finally{busy.value=false;}
}
onMounted(load);
</script>
<template>
 <Page title="公共网站库" description="只管理原版“添加网址”面板中的公共网站，不修改用户已经保存的个人桌面。">
  <Alert v-if="error" :message="error" type="error" show-icon class="mb-4" />
  <Alert v-if="refreshNotice" :message="refreshNotice" type="warning" show-icon class="mb-4" />
  <div class="bg-card rounded-lg p-6">
   <div class="mb-4 flex flex-wrap gap-3">
    <Input v-model:value="filters.q" aria-label="网站关键词" placeholder="名称、网址或简介" :maxlength="120" :disabled="busy" class="!w-64" allow-clear @press-enter="search" />
    <Select v-model:value="filters.category" aria-label="网站分类筛选" :disabled="busy" :options="[{label:'全部分类',value:''},{label:'仅热门（未分分类）',value:'popular-only'},...categories]" class="w-52" />
    <Select v-model:value="filters.status" aria-label="网站上架状态" :disabled="busy" :options="[{label:'全部状态',value:'all'},{label:'已上架',value:'published'},{label:'已下架',value:'unpublished'}]" class="w-32" />
    <Button type="primary" :disabled="busy" @click="search">查询</Button><Button :disabled="busy" @click="reset">重置</Button>
    <Button :loading="busy" @click="load">刷新</Button><Button type="primary" :disabled="busy||!!refreshNotice" @click="open()">添加网站</Button>
   </div>
  <p class="mb-4 text-sm text-muted-foreground">分类可多选；“热门”显示全部已上架网站，不选分类则仅出现在热门。排序数字越小越靠前。下架不删除用户已经添加的网址。</p>
  <Table size="middle" :data-source="rows" :columns="columns" row-key="id" :loading="busy" :scroll="{x:1030}" :pagination="{current:page,pageSize,total,showSizeChanger:true,pageSizeOptions:['20','50','100'],disabled:busy,showTotal:(count:number)=>'共 '+count+' 条'}" @change="changePage">
   <template #bodyCell="{column,record}">
    <span v-if="column.dataIndex==='url'" class="font-mono text-xs" :title="record.url">{{record.url}}</span>
    <template v-else-if="column.key==='category'">{{categoryName(record.categories)}}</template>
    <span v-else-if="column.dataIndex==='sortOrder'" class="font-mono tabular-nums">{{record.sortOrder}}</span>
    <Tag v-else-if="column.key==='published'" :color="record.published?'success':'default'">{{record.published?'已上架':'已下架'}}</Tag>
    <div v-else-if="column.key==='actions'" class="flex flex-wrap gap-1.5"><Button size="small" :disabled="busy||!!refreshNotice" @click="open(record as Website)">编辑</Button><Button size="small" :disabled="busy||!!refreshNotice" @click="toggle(record as Website)">{{record.published?'下架':'上架'}}</Button><Button size="small" danger :disabled="busy||!!refreshNotice" @click="remove(record as Website)">删除</Button></div>
   </template>
  </Table>
 </div>
 <Modal v-model:open="dialog" :title="editing?'编辑网站':'添加网站'" :confirm-loading="busy" :cancel-button-props="{disabled:busy}" :closable="!busy" :keyboard="!busy" :mask-closable="false" @ok="save" @cancel="!busy&&(modalError='')">
  <Alert v-if="modalError" :message="modalError" type="error" show-icon class="mb-4" />
  <div class="space-y-3">
   <div><label for="ws-name" class="mb-1 block text-sm font-medium">网站名称</label><Input id="ws-name" v-model:value="form.name" :maxlength="160" /></div>
   <div><label for="ws-url" class="mb-1 block text-sm font-medium">网址</label><Input id="ws-url" v-model:value="form.url" placeholder="https://example.com/" :maxlength="2000" /></div>
   <div><label for="ws-icon" class="mb-1 block text-sm font-medium">图标地址（可选）</label><Input id="ws-icon" v-model:value="form.icon" placeholder="https://example.com/icon.png" :maxlength="2000" /></div>
   <div><label for="ws-cat" class="mb-1 block text-sm font-medium">分类（可多选）</label><Select id="ws-cat" v-model:value="form.categories" mode="multiple" :options="categories" class="w-full" /></div>
   <div><label for="ws-desc" class="mb-1 block text-sm font-medium">简介（可选）</label><Input.TextArea id="ws-desc" v-model:value="form.description" :maxlength="1200" :rows="2" /></div>
   <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
    <div><label for="ws-sort" class="mb-1 block text-sm font-medium">排序</label><InputNumber id="ws-sort" v-model:value="form.sortOrder" :min="0" :max="1000000" :precision="0" class="!w-full" /></div>
    <div class="flex items-center justify-between sm:pt-6"><label for="ws-pub" class="text-sm font-medium">上架</label><Switch id="ws-pub" v-model:checked="form.published" /></div>
   </div>
  </div>
 </Modal>
 <Modal :open="!!deleting" :title="'删除网站 '+(deleting?.name||'')+'？'" ok-text="删除" cancel-text="取消" :ok-button-props="{danger:true}" :confirm-loading="busy" :cancel-button-props="{disabled:busy}" :closable="!busy" :keyboard="!busy" :mask-closable="false" @ok="confirmRemove" @cancel="!busy&&(deleting=null,modalError='')"><Alert v-if="modalError" :message="modalError" type="error" show-icon class="mb-3" /><p class="m-0">将从公共目录永久移除该网站，不修改已保存的个人桌面。此操作不可撤销。</p></Modal>
</Page>
</template>
