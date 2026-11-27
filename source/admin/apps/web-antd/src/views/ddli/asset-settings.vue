<script setup lang="ts">
import {onBeforeUnmount,onMounted,reactive,ref,watch} from 'vue';
import {Alert,Button,Input,InputNumber,Switch,message} from 'ant-design-vue';
import {ddli} from '#/api/ddli';

type AssetSettings={
 revision:number;
 enabled:boolean;
 provider:'r2';
 origin:string;
 maxFileBytes:number;
 maxPixels:number;
};

const emit=defineEmits<{'busy-change':[busy:boolean]}>();
const MAX_FILE_BYTES=14*1024*1024;
const revision=ref(0),busy=ref(false),loaded=ref(false),error=ref('');
const form=reactive({enabled:false,maxFileBytes:0});

function applyData(data:AssetSettings){
 revision.value=data.revision;
 Object.assign(form,{enabled:data.enabled,maxFileBytes:data.maxFileBytes});
 loaded.value=true;
}

async function fetchSettings(){
 if(busy.value)return;
 busy.value=true;error.value='';
 try{applyData(await ddli<AssetSettings>('/dtab/admin/assets/settings'));}
 catch(e){error.value=e instanceof Error?e.message:'读取设置失败';}
 finally{busy.value=false;}
}

async function save(){
 if(busy.value||!loaded.value)return;
 error.value='';
 if(!Number.isSafeInteger(form.maxFileBytes)||form.maxFileBytes<=0||form.maxFileBytes>MAX_FILE_BYTES){
  error.value='单文件限额必须为正整数，且不超过 14 MiB（14,680,064 字节）';return;
 }
 busy.value=true;
 try{
  await ddli('/dtab/admin/assets/settings','PUT',{
   expectedRevision:revision.value,...form,
  });
  try{
   applyData(await ddli<AssetSettings>('/dtab/admin/assets/settings'));
   message.success('保存配置成功');
  }catch(refreshError){
   loaded.value=false;
   error.value='配置已保存，但刷新失败：'+(refreshError instanceof Error?refreshError.message:'请求失败')+'。请手动刷新。';
  }
 }catch(e){
  if(typeof e==='object'&&e!==null&&'status' in e&&e.status===409){
   try{
    applyData(await ddli<AssetSettings>('/dtab/admin/assets/settings'));
    error.value='配置已被其他操作修改，已刷新为最新设置；请检查后重新保存。';
   }catch(refreshError){
    loaded.value=false;
    error.value='配置已被其他操作修改，刷新失败：'+(refreshError instanceof Error?refreshError.message:'请求失败')+'。请手动刷新后重试。';
   }
  }else error.value=e instanceof Error?e.message:'保存失败';
 }finally{busy.value=false;}
}
watch(busy,value=>emit('busy-change',value),{flush:'sync'});
onBeforeUnmount(()=>emit('busy-change',false));
onMounted(fetchSettings);
</script>

<template>
 <div class="max-w-2xl space-y-4 rounded-lg border p-4">
  <Alert v-if="error" :message="error" type="error" show-icon />
  <div class="flex items-center justify-between border-b pb-3">
   <div>
    <label for="system-assets-enabled" class="block font-medium">系统素材上传</label>
    <p class="mt-0.5 text-xs text-muted-foreground">关闭后前台将禁止新的系统素材上传，已上传素材仍可访问。</p>
   </div>
   <Switch id="system-assets-enabled" v-model:checked="form.enabled" :disabled="busy||!loaded" />
  </div>
  <div class="grid gap-4 sm:grid-cols-2">
   <div><label for="system-storage-provider" class="mb-1 block text-sm font-medium">存储类型</label><Input id="system-storage-provider" value="R2" class="font-mono" readonly /></div>
   <div>
    <label for="system-asset-bytes" class="mb-1 block text-sm font-medium">单文件上限</label>
    <InputNumber id="system-asset-bytes" v-model:value="form.maxFileBytes" :min="1" :max="MAX_FILE_BYTES" :step="1" :precision="0" addon-after="字节" :disabled="busy||!loaded" class="!w-full" />
    <p class="mt-1 text-xs text-muted-foreground font-mono tabular-nums">约 {{ (Number(form.maxFileBytes || 0) / 1048576).toFixed(2) }} MiB（上限 14 MiB）</p>
   </div>
  </div>
  <div class="flex gap-3 pt-1">
   <Button type="primary" :loading="busy" :disabled="!loaded" @click="save">保存</Button>
   <Button :disabled="busy" @click="fetchSettings">刷新</Button>
  </div>
 </div>
</template>
