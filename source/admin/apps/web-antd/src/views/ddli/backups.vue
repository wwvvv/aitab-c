<script setup lang="ts">
import {onMounted,ref} from 'vue';
import {Page} from '@vben/common-ui';
import {Alert,Button,Modal,Table,Tag,message} from 'ant-design-vue';
import {ddli} from '#/api/ddli';

type Source='scheduled'|'manual';
type Backup={source:Source;name:string;size:number;modifiedAt:string};
type BackupRun={status:'success'|'failed'|'missing'|'unavailable';at:string|null;stage:string|null;exitCode:number|null};
type Catalog={items:Backup[];sources:Record<Source,{available:boolean}>;scheduledLastSuccess:{status:'recorded'|'missing'|'unavailable';at:string|null};scheduledLastRun?:BackupRun};
const data=ref<Catalog|null>(null),busy=ref(false),error=ref(''),enabled=ref<boolean|null>(null),readOnly=ref(true),page=ref(1);
const columns=[{title:'文件名',dataIndex:'name'},{title:'来源',key:'source'},{title:'文件修改时间',key:'modifiedAt'},{title:'大小',key:'size'},{title:'操作',key:'actions'}];
const label=(source:Source)=>source==='scheduled'?'定时备份':'手动归档';
const time=(value:string|null)=>value?new Date(value).toLocaleString('zh-CN',{hour12:false}):'';
const size=(bytes:number)=>bytes<1024?bytes+' B':bytes<1048576?(bytes/1024).toFixed(1)+' KB':(bytes/1048576).toFixed(1)+' MB';
const download=(row:Backup)=>'/dtab/admin/backups/'+encodeURIComponent(row.source)+'/'+encodeURIComponent(row.name);
async function refresh(){
 const capabilities=await ddli<{backups:{enabled:boolean;readOnly:boolean}}>('/dtab/admin/capabilities');
 enabled.value=capabilities.backups.enabled;readOnly.value=capabilities.backups.readOnly!==false;
 data.value=enabled.value?await ddli<Catalog>('/dtab/admin/backups'):null;
 page.value=Math.min(page.value,Math.max(1,Math.ceil((data.value?.items.length||0)/20)));
}
async function load(){
 if(busy.value)return;busy.value=true;error.value='';
 try{await refresh();}
 catch(e){data.value=null;enabled.value=null;error.value=e instanceof Error?e.message:'备份记录读取失败';}finally{busy.value=false;}
}
const deleting=ref<Backup|null>(null);
function remove(row:Backup){deleting.value=row;}
async function confirmRemove(){
 if(busy.value||!deleting.value)return;
 const row=deleting.value;busy.value=true;error.value='';
 try{await ddli(download(row),'DELETE');await refresh();deleting.value=null;message.success('备份已删除');}
 catch(e){error.value=e instanceof Error?e.message:'删除失败';message.error(error.value);}
 finally{busy.value=false;}
}
onMounted(load);
</script>
<template>
 <Page title="备份记录" description="查看当前环境可用的数据库归档与最近备份时间。">
  <Alert v-if="error" :message="error" type="error" show-icon class="mb-4" />
  <Alert v-if="enabled===false" message="当前环境尚未启用备份归档查看。" description="配置备份归档后，此处会显示可下载的记录。" type="info" show-icon class="mb-4" />
  <div class="bg-card rounded-lg p-6">
  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
   <Button :loading="busy" @click="load">刷新</Button>
   <span v-if="data" class="text-xs text-muted-foreground">共 {{data.items.length}} 份 .dump 归档</span>
  </div>
  <template v-if="data">
   <div class="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
    <div class="rounded-lg border p-3">
     <div class="text-xs text-muted-foreground">归档写入模式</div>
     <div class="mt-1 flex items-center gap-2"><Tag :color="readOnly?'default':'success'">{{readOnly?'只读（不可删除）':'可管理'}}</Tag></div>
    </div>
    <div class="rounded-lg border p-3">
     <div class="text-xs text-muted-foreground">定时备份最近成功</div>
     <div class="mt-1 font-mono text-sm font-medium tabular-nums">{{data.scheduledLastSuccess.status==='recorded'?time(data.scheduledLastSuccess.at):data.scheduledLastSuccess.status==='missing'?'尚无成功记录':'暂不可读取'}}</div>
    </div>
    <div class="rounded-lg border p-3">
     <div class="text-xs text-muted-foreground">归档目录</div>
     <div class="mt-1 flex flex-wrap gap-1.5">
      <Tag v-for="source in (['scheduled','manual'] as const)" :key="source" :color="data.sources[source].available?'success':'warning'">{{label(source)}}：{{data.sources[source].available?'正常':'不可读'}}</Tag>
     </div>
    </div>
   </div>
   <Alert v-if="data.scheduledLastRun?.status==='failed'" message="最近备份失败" :description="'失败时间：'+time(data.scheduledLastRun.at)" type="error" show-icon class="mb-3" />
   <Alert v-else-if="data.scheduledLastRun?.status==='unavailable'" message="最近备份执行状态暂不可读取。" type="warning" show-icon class="mb-3" />
   <Alert v-if="data.scheduledLastSuccess.status!=='recorded'&&data.scheduledLastSuccess.status!=='missing'" message="定时备份成功记录暂不可读取。" type="warning" show-icon class="mb-3" />
   <template v-for="source in (['scheduled','manual'] as const)" :key="source">
    <Alert v-if="!data.sources[source].available" :message="label(source)+'目录不可读取，请检查归档目录和读取权限。'" type="warning" show-icon class="mb-3" />
   </template>
   <p class="mb-4 text-xs text-muted-foreground">仅列出 .dump 归档文件，不包含未完成文件。修改时间不是创建时间；列出归档不代表每份文件都已验证可以恢复。文件包含数据库内容，请妥善保管。</p>
   <Table size="middle" :data-source="data.items" :columns="columns" :row-key="(row:Backup)=>row.source+'/'+row.name" :loading="busy" :pagination="{current:page,pageSize:20,showSizeChanger:false,onChange:(value:number)=>page=value}" :scroll="{x:900}">
    <template #bodyCell="{column,record}">
     <Tag v-if="column.key==='source'" :color="record.source==='scheduled'?'processing':'default'">{{label(record.source)}}</Tag>
     <span v-else-if="column.key==='modifiedAt'" class="font-mono text-xs tabular-nums">{{time(record.modifiedAt)}}</span>
     <span v-else-if="column.key==='size'" class="font-mono text-xs tabular-nums">{{size(record.size)}}（{{record.size}} 字节）</span>
     <div v-else-if="column.key==='actions'" class="flex items-center gap-2"><a :href="download(record as Backup)" target="_blank" rel="noopener" class="ant-btn ant-btn-link ant-btn-sm px-1">下载</a><Button size="small" danger :disabled="busy||readOnly" :title="readOnly?'当前备份归档为只读，无法删除':''" @click="remove(record as Backup)">删除</Button></div>
    </template>
   </Table>
  </template>
 </div>
 <Modal :open="!!deleting" :title="'删除备份 '+(deleting?.name||'')+'？'" ok-text="删除" cancel-text="取消" :ok-button-props="{danger:true}" :confirm-loading="busy" :cancel-button-props="{disabled:busy}" :closable="!busy" :keyboard="!busy" :mask-closable="false" @ok="confirmRemove" @cancel="!busy&&(deleting=null)"><p>仅永久删除此归档，不会执行恢复。此操作不可撤销。</p></Modal>
</Page>
</template>
