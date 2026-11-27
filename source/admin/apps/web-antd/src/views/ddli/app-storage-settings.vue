<script setup lang="ts">
import {onMounted,reactive,ref} from 'vue';
import {Alert,Button,Checkbox,Input,Select,Switch,Tag,message} from 'ant-design-vue';
import {ddli} from '#/api/ddli';

const props=defineProps<{appId:string}>();
type Settings={revision:number;enabled:boolean;origin:string;channel:string;channelName:string;tokenConfigured:boolean};
const revision=ref(0),busy=ref(false),loaded=ref(false),error=ref(''),tokenConfigured=ref(false);
const form=reactive({enabled:false,origin:'',channel:'telegram',channelName:'',token:'',clearToken:false});
const channels=['telegram','discord','huggingface','webdav','s3','cfr2'].map(value=>({label:value,value}));
const path=()=>'/dtab/admin/app-storage/'+encodeURIComponent(props.appId);
function apply(data:Settings){
 revision.value=data.revision;tokenConfigured.value=data.tokenConfigured;
 Object.assign(form,{enabled:data.enabled,origin:data.origin,channel:data.channel,channelName:data.channelName,token:'',clearToken:false});
 loaded.value=true;
}
async function refresh(){
 if(busy.value)return;
 busy.value=true;loaded.value=false;error.value='';
 try{apply(await ddli<Settings>(path()));}
 catch(e){error.value=e instanceof Error?e.message:'读取失败';}
 finally{busy.value=false;}
}
async function save(){
 if(busy.value||!loaded.value)return;
 busy.value=true;error.value='';
 try{
  const data=await ddli<Settings>(path(),'PUT',{expectedRevision:revision.value,enabled:form.enabled,origin:form.origin,channel:form.channel,channelName:form.channelName,token:form.token,clearToken:form.clearToken});
  apply(data);message.success('保存成功');
 }catch(e){
  if(typeof e==='object'&&e!==null&&'status' in e&&e.status===409){
   try{
    const latest=await ddli<Settings>(path());revision.value=latest.revision;tokenConfigured.value=latest.tokenConfigured;
    error.value='配置已更改，请检查后重新保存';
   }catch(refreshError){loaded.value=false;error.value=refreshError instanceof Error?refreshError.message:'刷新失败';}
  }else error.value=e instanceof Error?e.message:'保存失败';
 }finally{busy.value=false;}
}
onMounted(refresh);
</script>

<template>
 <div class="max-w-2xl space-y-4 rounded-lg border p-4">
  <div class="font-medium">应用媒体存储配置</div>
  <Alert v-if="error" :message="error" type="error" show-icon />
  <div class="flex items-center justify-between">
   <label for="app-storage-enabled" class="text-sm font-medium">启用</label>
   <Switch id="app-storage-enabled" v-model:checked="form.enabled" :disabled="busy||!loaded" />
  </div>
  <div>
   <label for="app-storage-origin" class="mb-1 block text-sm font-medium">地址</label>
   <Input id="app-storage-origin" v-model:value="form.origin" :disabled="busy||!loaded" />
  </div>
  <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
   <div>
    <label for="app-storage-channel" class="mb-1 block text-sm font-medium">渠道</label>
    <Select id="app-storage-channel" v-model:value="form.channel" :options="channels" :disabled="busy||!loaded" class="!w-full" />
   </div>
   <div>
    <label for="app-storage-channel-name" class="mb-1 block text-sm font-medium">渠道名</label>
    <Input id="app-storage-channel-name" v-model:value="form.channelName" :disabled="busy||!loaded" />
   </div>
  </div>
  <div>
   <div class="mb-1 flex items-center gap-2"><label for="app-storage-token" class="text-sm font-medium">Token</label><Tag :color="tokenConfigured?'success':'default'">{{ tokenConfigured ? '已设置' : '未设置' }}</Tag></div>
   <Input.Password id="app-storage-token" v-model:value="form.token" :disabled="busy||!loaded||form.clearToken" autocomplete="new-password" />
  </div>
  <Checkbox v-model:checked="form.clearToken" :disabled="busy||!loaded||!!form.token">清除 Token</Checkbox>
  <div class="flex gap-3">
   <Button type="primary" :loading="busy" :disabled="!loaded" @click="save">保存</Button>
   <Button :disabled="busy" @click="refresh">刷新</Button>
  </div>
 </div>
</template>
