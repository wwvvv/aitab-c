<script setup lang="ts">
import {computed,onBeforeUnmount,onMounted,reactive,ref,watch} from 'vue';
import {Alert,Button,Checkbox,Input,Modal,Select,Switch,Table,Tag,message} from 'ant-design-vue';
import {ddli} from '#/api/ddli';

type Field={key:string;label:string;kind:'text'|'secret'|'boolean';required?:boolean};
type ChannelType={type:string;label:string;fields:Field[]};
type Channel={key:string;type:string;name:string;enabled:boolean;fixed:boolean;fields:Record<string,string|boolean|number>;configuredSecrets:string[]};
type Service={origin:string;connected:boolean;checkedAt:string;latencyMs:number;revision:string;defaultChannel:string;defaultChannelName:string;channels:Channel[];channelTypes:ChannelType[]};
type Check={ok:boolean;checkedAt:string;latencyMs:number;checks:{name:string;ok:boolean;message:string}[]};
const emit=defineEmits<{'busy-change':[busy:boolean]}>();
const base='/dtab/admin/storage',busy=ref(false),error=ref(''),loadError=ref<'unconfigured'|'request'|''>(''),service=ref<Service|null>(null),checks=ref<Record<string,Check>>({}),activeCheck=ref('');
const editor=ref(false),editing=ref<Channel|null>(null),deleting=ref<Channel|null>(null);
const form=reactive({type:'',name:'',enabled:true,fields:{} as Record<string,string|boolean|number>,secrets:{} as Record<string,string>,clearSecrets:[] as string[]});
const schema=computed(()=>service.value?.channelTypes.find(t=>t.type===form.type));
const options=computed(()=>service.value?.channelTypes.map(t=>({label:t.label,value:t.type}))||[]);
const columns=[{title:'渠道',key:'name'},{title:'类型',key:'type'},{title:'状态',key:'enabled'},{title:'连接检测',key:'status'},{title:'操作',key:'actions'}];
const typeName=(type:string)=>service.value?.channelTypes.find(item=>item.type===type)?.label||type;
const isDefault=(channel:Channel)=>channel.type===service.value?.defaultChannel&&channel.name===service.value?.defaultChannelName;
const time=(value:string)=>{if(!value)return '未检查';const date=new Date(value);return Number.isNaN(date.getTime())?'未检查':date.toLocaleString('zh-CN',{hour12:false});};
async function load(){if(busy.value)return;busy.value=true;error.value='';loadError.value='';try{service.value=await ddli<Service>(`${base}/service`);checks.value={};activeCheck.value='';}catch(e){service.value=null;checks.value={};activeCheck.value='';loadError.value=e instanceof Error&&(e as Error&{status?:number}).status===503&&e.message==='存储服务未配置'?'unconfigured':'request';error.value=e instanceof Error?e.message:'服务读取失败';}finally{busy.value=false;}}
function openEditor(channel?:Channel){error.value='';editing.value=channel||null;Object.assign(form,{type:channel?.type||'',name:channel?.name||'',enabled:channel?.enabled??true,fields:{...(channel?.fields||{})},secrets:{},clearSecrets:[]});editor.value=true;}
function changeType(){form.fields={};form.secrets={};form.clearSecrets=[];}
async function save(){if(busy.value||!service.value)return;busy.value=true;error.value='';try{service.value=await ddli<Service>(`${base}/channels`,'POST',{expectedRevision:service.value.revision,...(editing.value?{originalKey:editing.value.key}:{}),type:form.type,name:form.name,enabled:form.enabled,fields:form.fields,secrets:form.secrets,clearSecrets:form.clearSecrets});editor.value=false;checks.value={};message.success('渠道已保存');}catch(e){error.value=e instanceof Error?e.message:'保存失败';}finally{busy.value=false;}}
async function remove(){if(busy.value||!service.value||!deleting.value)return;busy.value=true;error.value='';try{service.value=await ddli<Service>(`${base}/channels`,'DELETE',{expectedRevision:service.value.revision,key:deleting.value.key});deleting.value=null;checks.value={};message.success('渠道已删除');}catch(e){error.value=e instanceof Error?e.message:'删除失败';}finally{busy.value=false;}}
async function check(key=''){if(busy.value)return;busy.value=true;error.value='';try{const result=await ddli<Check>(`${base}/check`,'POST',key?{key}:{});checks.value={...checks.value,[key]:result};activeCheck.value=key||'service';if(!key&&service.value)Object.assign(service.value,{connected:result.ok,checkedAt:result.checkedAt,latencyMs:result.latencyMs});}catch(e){error.value=e instanceof Error?e.message:'检查失败';}finally{busy.value=false;}}
const displayedCheck=computed(()=>checks.value[activeCheck.value==='service'?'':activeCheck.value]);
watch(busy,value=>emit('busy-change',value),{flush:'sync'});
onBeforeUnmount(()=>emit('busy-change',false));
onMounted(load);
</script>
<template>
 <div class="space-y-4 pt-2">
  <Alert v-if="loadError==='unconfigured'" message="存储服务未配置" description="部署方尚未完成存储服务配置或配置无效。请联系部署方检查配置，完成后点击刷新。" type="warning" show-icon />
  <Alert v-else-if="loadError==='request'" message="无法读取存储服务" :description="`${error}。请检查网络或服务状态后刷新；持续失败请联系部署方。`" type="error" show-icon />
  <Alert v-else-if="error&&!editor&&!deleting" :message="error" type="error" show-icon />
 <div v-if="service" class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
  <div class="rounded-lg border p-3"><div class="mb-1.5 text-xs text-muted-foreground">服务地址</div><div class="break-all font-mono text-xs">{{service.origin}}</div></div>
  <div class="rounded-lg border p-3"><div class="mb-1.5 text-xs text-muted-foreground">运行状态</div><Tag :color="service.connected?'success':'error'">{{service.connected?'已连接':'未连接'}}</Tag></div>
  <div class="rounded-lg border p-3"><div class="mb-1.5 text-xs text-muted-foreground">默认渠道</div><div class="font-medium">{{service.defaultChannelName||typeName(service.defaultChannel)}}</div></div>
  <div class="rounded-lg border p-3"><div class="mb-1.5 text-xs text-muted-foreground">响应延迟</div><div class="font-mono text-lg font-semibold tabular-nums">{{service.checkedAt&&time(service.checkedAt)!=='未检查'&&Number.isFinite(service.latencyMs)?`${service.latencyMs} ms`:'未检查'}}</div></div>
 </div>
 <div class="flex flex-wrap items-center gap-3">
  <Button type="primary" :disabled="busy||!service" @click="openEditor()">添加渠道</Button>
  <Button :disabled="busy||!service" @click="check()">检查服务</Button>
  <Button :loading="busy" @click="load">刷新</Button>
  <span v-if="service" class="ml-auto font-mono text-xs text-muted-foreground tabular-nums">检查时间 {{time(service.checkedAt)}}</span>
 </div>
 <Alert v-if="service&&!service.channels.length" message="暂无存储渠道" description="存储服务已读取，但没有渠道。需要使用存储功能时，请由有权限的管理员添加渠道。" type="info" show-icon />
 <div v-if="displayedCheck" class="space-y-1.5 rounded-lg border p-3" :class="displayedCheck.ok?'border-emerald-500/40 bg-emerald-500/5':'border-red-500/40 bg-red-500/5'">
  <div class="flex flex-wrap items-center gap-2 text-sm"><Tag :color="displayedCheck.ok?'success':'error'">{{displayedCheck.ok?'检查通过':'检查失败'}}</Tag><span class="font-mono text-xs text-muted-foreground tabular-nums">{{time(displayedCheck.checkedAt)}} · {{displayedCheck.latencyMs}} ms</span></div>
  <template v-for="item in displayedCheck.checks" :key="item.name"><div v-if="!item.ok" class="text-xs text-red-600 dark:text-red-400">{{item.name}}：{{item.message}}</div></template>
 </div>
 <Table v-if="service" size="middle" :data-source="service.channels" :columns="columns" row-key="key" :pagination="false" :loading="busy" :scroll="{x:800}">
  <template #bodyCell="{column,record}">
   <div v-if="column.key==='name'" class="flex flex-wrap items-center gap-2"><span class="font-medium">{{record.name}}</span><Tag v-if="isDefault(record as Channel)" color="processing">默认</Tag><Tag v-if="record.fixed">固定</Tag></div>
   <template v-else-if="column.key==='type'">{{typeName(record.type)}}</template>
   <template v-else-if="column.key==='enabled'"><Tag :color="record.enabled?'success':'default'">{{record.enabled?'已启用':'已停用'}}</Tag></template>
   <template v-else-if="column.key==='status'"><Tag :color="checks[record.key]?(checks[record.key]?.ok?'success':'error'):'default'">{{checks[record.key]?(checks[record.key]?.ok?'检查通过':'检查失败'):'未检查'}}</Tag></template>
   <div v-else-if="column.key==='actions'" class="flex flex-wrap gap-1.5"><Button size="small" :disabled="busy" @click="check(record.key)">检查</Button><Button size="small" :disabled="busy" @click="openEditor(record as Channel)">编辑</Button><Button size="small" danger :disabled="busy||record.fixed||isDefault(record as Channel)" @click="error='';deleting=record as Channel">删除</Button></div>
  </template>
 </Table>
 <Modal destroy-on-close :open="editor" :title="editing?'编辑渠道':'添加渠道'" ok-text="保存" cancel-text="取消" :confirm-loading="busy" :mask-closable="false" @ok="save" @cancel="!busy&&(editor=false,error='')">
  <div class="space-y-3">
   <Alert v-if="error" :message="error" type="error" show-icon />
   <div><label class="mb-1 block">类型</label><Select v-model:value="form.type" :options="options" :disabled="busy||!!editing" class="w-full" @change="changeType" /></div>
   <div><label class="mb-1 block">名称</label><Input v-model:value="form.name" :disabled="busy||!!editing?.fixed" /></div>
    <div class="flex items-center gap-3"><span>启用</span><Switch v-model:checked="form.enabled" :disabled="busy||!!editing?.fixed" /></div>
    <div v-for="field in schema?.fields||[]" :key="field.key">
     <label class="mb-1 block">{{field.label}}{{field.required?' *':''}}</label>
     <template v-if="field.kind==='secret'"><Input.Password v-model:value="form.secrets[field.key]" :disabled="busy||!!editing?.fixed||form.clearSecrets.includes(field.key)" :autocomplete="'new-password'" /><div v-if="editing?.configuredSecrets.includes(field.key)" class="mt-1 flex items-center gap-3"><span>已设置</span><Checkbox :checked="form.clearSecrets.includes(field.key)" :disabled="busy||!!editing.fixed" @change="(event:any)=>form.clearSecrets=event.target.checked?[...form.clearSecrets,field.key]:form.clearSecrets.filter(key=>key!==field.key)">清除</Checkbox></div></template>
     <Switch v-else-if="field.kind==='boolean'" :checked="form.fields[field.key]===true" :disabled="busy||!!editing?.fixed" @change="(value:any)=>form.fields[field.key]=Boolean(value)" />
     <Input v-else :value="form.fields[field.key] as string" :disabled="busy||!!editing?.fixed" @update:value="(value:string)=>form.fields[field.key]=value" />
    </div>
   </div>
  </Modal>
  <Modal destroy-on-close :open="!!deleting" :title="`确认删除渠道 ${deleting?.name||''}？`" ok-text="删除" cancel-text="取消" :ok-button-props="{danger:true}" :confirm-loading="busy" :mask-closable="false" @ok="remove" @cancel="!busy&&(deleting=null)"><Alert v-if="error" :message="error" type="error" show-icon /></Modal>
 </div>
</template>
