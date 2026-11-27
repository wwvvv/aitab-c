<script setup lang="ts">
import {computed,onBeforeUnmount,onMounted,reactive,ref,watch} from 'vue';
import {Alert,Button,InputNumber,Select,Switch,message} from 'ant-design-vue';
import {ddli} from '#/api/ddli';

type Settings={revision:number;enabled:boolean;uploadsEnabled:boolean;maxFileBytes:number;channel:string;channelName:string};
type Channel={key:string;type:string;name:string;enabled:boolean;fields:Record<string,unknown>};
type Service={channels:Channel[];channelTypes:{type:string;label:string}[]};
const props=defineProps<{disabled:boolean}>();
const emit=defineEmits<{'busy-change':[busy:boolean]}>();
const busy=ref(false),loaded=ref(false),error=ref(''),service=ref<Service|null>(null);
const form=reactive<Settings>({revision:0,enabled:true,uploadsEnabled:true,maxFileBytes:10485760,channel:'',channelName:''});
const locked=computed(()=>busy.value||props.disabled);
const selected=computed({get:()=>form.channel?`${form.channel}:${form.channelName}`:'',set:(value:string)=>{const channel=service.value?.channels.find(c=>c.key===value);form.channel=channel?.type||'';form.channelName=channel?.name||'';}});
const options=computed(()=>[{label:'服务默认渠道',value:''},...(service.value?.channels||[]).filter(c=>c.enabled&&(['telegram','discord'].includes(c.type)||c.type==='huggingface'&&c.fields.isPrivate===true)).map(c=>({label:`${c.name} · ${service.value?.channelTypes.find(t=>t.type===c.type)?.label||c.type}`,value:c.key})),...(form.channel&&!service.value?.channels.some(c=>c.key===selected.value&&c.enabled&&(['telegram','discord'].includes(c.type)||c.type==='huggingface'&&c.fields.isPrivate===true))?[{label:`${form.channelName} · 不可用`,value:selected.value,disabled:true}]:[])]);
async function load(){if(locked.value)return;busy.value=true;loaded.value=false;error.value='';try{const [settings,channels]=await Promise.all([ddli<Settings>('/dtab/admin/gallery/settings'),ddli<Service>('/dtab/admin/storage/service')]);Object.assign(form,settings);service.value=channels;loaded.value=true;}catch(e){error.value=e instanceof Error?e.message:'读取失败';}finally{busy.value=false;}}
async function save(){if(locked.value||!loaded.value)return;busy.value=true;error.value='';try{const {revision,...settings}=form;const saved=await ddli<Settings>('/dtab/admin/gallery/settings','PUT',{expectedRevision:revision,...settings});Object.assign(form,saved);message.success('相册配置已保存');}catch(e){error.value=e instanceof Error?e.message:'保存失败';}finally{busy.value=false;}}
watch(busy,value=>emit('busy-change',value),{flush:'sync'});
onBeforeUnmount(()=>emit('busy-change',false));
onMounted(load);
</script>
<template>
 <section class="space-y-3 border-t pt-4" aria-label="相册配置">
  <div class="font-medium">相册配置</div>
  <Alert v-if="error" :message="error" type="error" show-icon />
  <div class="grid gap-4 sm:grid-cols-2">
   <div class="flex items-center justify-between"><label for="gallery-enabled">启用相册</label><Switch id="gallery-enabled" v-model:checked="form.enabled" :disabled="locked||!loaded" /></div>
   <div class="flex items-center justify-between"><label for="gallery-uploads">允许上传</label><Switch id="gallery-uploads" v-model:checked="form.uploadsEnabled" :disabled="locked||!loaded" /></div>
   <div><label for="gallery-channel" class="mb-1 block text-sm font-medium">存储渠道</label><Select id="gallery-channel" v-model:value="selected" :options="options" :disabled="locked||!loaded" class="w-full" /></div>
   <div><label for="gallery-max-bytes" class="mb-1 block text-sm font-medium">单文件上限</label><InputNumber id="gallery-max-bytes" v-model:value="form.maxFileBytes" :min="1" :max="16*1024*1024" :precision="0" :disabled="locked||!loaded" addon-after="字节" class="!w-full" /><p class="mt-1 text-xs text-muted-foreground font-mono tabular-nums">约 {{ (Number(form.maxFileBytes || 0) / 1048576).toFixed(2) }} MiB（上限 16 MiB）</p></div>
  </div>
 <div class="flex gap-2"><Button type="primary" :loading="busy" :disabled="locked||!loaded" @click="save">保存相册配置</Button><Button :disabled="locked" @click="load">刷新</Button></div>
</section>
</template>
