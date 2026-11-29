<script setup lang="ts">
import {defineAsyncComponent,ref} from 'vue';
import CreatorPage from '../CreatorPage.vue';
import {useCreator} from '../useCreator';
import {platform} from '../session';
import {useVbenForm} from '@aitab/ui/form';
import {useRoute,useRouter} from 'vue-router';
import Button from 'ant-design-vue/es/button';
const Upload=defineAsyncComponent(()=>import('ant-design-vue/es/upload'));
const Progress=defineAsyncComponent(()=>import('ant-design-vue/es/progress'));
import {diagnosticList,message,record,toRelease,type AppItem,type Diagnostic,type Release} from '../models';
import { MAX_PACKAGE_BYTES, PACKAGE_SIZE_LABEL } from '../../../../../workers/src/packages/size.mjs';
const {agreement, csrf, busy, error, notice, loading, call, initialize} = useCreator();
const router=useRouter(),appId=String(useRoute().params.appId);
const app=ref<AppItem>(),releases=ref<Release[]>([]),file=ref<File|null>(null),uploadProgress=ref(0);
const validationErrors=ref<Diagnostic[]>([]),validationWarnings=ref<Diagnostic[]>([]),candidateVersion=ref(''),nicknameAuth=ref(false);
const [PackageForm]=useVbenForm({schema:[{fieldName:'version',label:'候选版本号',component:'Input',componentProps:{placeholder:'x.y.z'},rules:'required'},{fieldName:'nicknameAuth',label:'允许使用用户头像昵称',component:'Checkbox'}],submitButtonOptions:{content:'上传并校验'},handleSubmit:async values=>{candidateVersion.value=values.version;nicknameAuth.value=values.nicknameAuth===true;await upload();}});
const options=(items:string[])=>items.map(value=>({label:value,value}));
const [Profile,profile]=useVbenForm({schema:[
  {fieldName:'name',label:'名称',component:'Input',rules:'required',componentProps:{maxlength:120}},
  {fieldName:'kind',label:'分类',component:'Select',componentProps:{options:[{label:'应用',value:'app'},{label:'游戏',value:'game'}]}},
  {fieldName:'summary',label:'简介',component:'Input',componentProps:{maxlength:400}},
  {fieldName:'description',label:'详情',component:'Textarea',componentProps:{maxlength:20000}},
  {fieldName:'tags',label:'标签',component:'Select',componentProps:{mode:'tags',style:{width:'100%'},tokenSeparators:[',','，']}},
  {fieldName:'visibility',label:'可见范围',component:'Select',componentProps:{options:options(['public','invitation','private'])}},
],submitButtonOptions:{content:'保存应用资料'},handleSubmit:async values=>{
  try {await call(`/creator/apps/${encodeURIComponent(appId)}`,'PUT',values);notice.value='应用资料已保存';}
  catch(e){error.value=message(e,'保存失败');}
}});
initialize(async()=>{app.value=await platform<AppItem>(`/creator/apps/${encodeURIComponent(appId)}`);releases.value=(await platform<{items:Release[]}>(`/creator/apps/${encodeURIComponent(appId)}/releases`)).items;void profile.setValues(app.value);});
async function chooseZip(value:File){if(value.size>MAX_PACKAGE_BYTES){error.value=`包体积不能超过 ${PACKAGE_SIZE_LABEL}`;file.value=null;return (await import('ant-design-vue/es/upload')).default.LIST_IGNORE;}file.value=value;error.value='';return false;}
function chooseImage(slot:'icon'|'cover',value:File){void uploadImage(slot,value);return false;}
  function putUpload(url: string, method: string, headers: Record<string, string>, data: File, onProgress: (fraction: number) => void) {
    return new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open(method, url);
      for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
      xhr.upload.onprogress = event => { if (event.lengthComputable) onProgress(event.loaded / event.total); };
      xhr.onerror = () => reject(Error('图片传输失败'));
      xhr.onload = () => xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(Error(`图片存储返回 ${xhr.status}`));
      xhr.send(data);
    });
  }

  function uploadPackageRequest(releaseId: string, archive: File): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', `/api/v1/creator/releases/${encodeURIComponent(releaseId)}/package`);
      xhr.setRequestHeader('Accept', 'application/json');
      xhr.setRequestHeader('Content-Type', 'application/zip');
      xhr.setRequestHeader('X-CSRF-Token', csrf.value);
      xhr.upload.onprogress = event => {
        if (event.lengthComputable) uploadProgress.value = Math.round(event.loaded / event.total * 100);
      };
      xhr.onerror = () => reject(Error('包上传连接失败'));
      xhr.onload = () => {
        let payload: unknown = null;
        try { payload = JSON.parse(xhr.responseText); } catch { payload = null; }
        const response = record(payload);
        if (xhr.status >= 200 && xhr.status < 300 && response.data !== undefined) {
          resolve(response.data);
          return;
        }
        const detail = record(response.error);
        reject(Object.assign(
          Error(typeof detail.message === 'string' ? detail.message : typeof response.msg === 'string' ? response.msg : `包上传失败（${xhr.status}）`),
          { data: response.error ?? response.data, code: detail.code },
        ));
      };
      xhr.send(archive);
    });
  }

  async function upload() {
    
    if (!agreement.value?.signed) { error.value = '请先签署正式创作者协议'; return; }
    const archive = file.value;
    if (!archive) { error.value = '请选择 zip 文件'; return; }
    if (archive.size > MAX_PACKAGE_BYTES) {
      error.value = `包体积不能超过 ${PACKAGE_SIZE_LABEL}`;
      return;
    }
    const version = candidateVersion.value.trim();
    if (!version) { error.value = '请输入候选版本号'; return; }
    busy.value = true;
    uploadProgress.value = 0;
    validationErrors.value = [];
    validationWarnings.value = [];
    error.value = '';
    try {
      const existing = releases.value.find(item => item.version === version && item.packageBytes == null && item.status === 'candidate');
      const candidate = existing || toRelease(await call('/creator/releases', 'POST', {
        appId: appId,
        version,
        channel: 'stable',
        nicknameAuth: nicknameAuth.value,
      }));
      const uploaded = toRelease(await uploadPackageRequest(candidate.releaseId, archive));

      validationErrors.value = uploaded.report?.errors || [];
      validationWarnings.value = uploaded.report?.warnings || [];
      await router.push({name:'release',params:{appId,releaseId:candidate.releaseId}});
    } catch (e: unknown) {
      const failure = record(e);
      const detail = record(failure.data);
      validationErrors.value = diagnosticList(detail.errors);
      if (!validationErrors.value.length && e instanceof Error && typeof failure.code === 'string') {
        validationErrors.value = [{ code: failure.code, message: e.message }];
      }
      validationWarnings.value = diagnosticList(detail.warnings);
      error.value = message(e, '包上传或校验失败');
    } finally {
      busy.value = false;
    }
  }

  async function uploadImage(slot: 'icon' | 'cover', image: File) {
    if (!agreement.value?.signed) { error.value = '请先签署正式创作者协议'; return; }
    
    if (!image.type.startsWith('image/')) { error.value = '请选择图片文件'; return; }
    busy.value = true;
    error.value = '';
    uploadProgress.value = 0;
    try {
      const bytes = await image.arrayBuffer();
      const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), value => value.toString(16).padStart(2, '0')).join('');
      const intent = record(await call('/uploads', 'POST', { appId: appId, purpose: 'asset', size: image.size, contentType: image.type, sha256: digest }));
      const put = record(intent.put);
      if (intent.mode !== 'single' || typeof intent.uploadId !== 'string' || typeof put.url !== 'string' || typeof put.method !== 'string') {
        throw Error('图片文件过大，暂不支持分片上传');
      }
      const headers = record(put.headers);
      await putUpload(put.url, put.method, Object.fromEntries(Object.entries(headers).filter((entry): entry is [string, string] => typeof entry[1] === 'string')), image, fraction => { uploadProgress.value = Math.round(fraction * 75); });
      await call(`/uploads/${encodeURIComponent(intent.uploadId)}/finalize`);
      const registered = record(await call('/files', 'POST', { uploadId: intent.uploadId, appId: appId }));
      if (typeof registered.fileId !== 'string') throw Error('文件登记失败');
      await call(`/creator/apps/${encodeURIComponent(appId)}/media`, 'POST', { fileId: registered.fileId, slot });
      uploadProgress.value = 100;
      notice.value = `${slot === 'icon' ? '图标' : '封面'}已转换，随候选版本审核后公开`;
      app.value = await platform(`/creator/apps/${encodeURIComponent(appId)}`) as AppItem;
    } catch (e: unknown) {
      error.value = message(e, '图片上传失败');
    } finally {
      busy.value = false;
    }
  }
</script>

<template>
<CreatorPage title="上传与更新" :error="error" :notice="notice" :loading="loading">
    <RouterLink :to="{name:'status',params:{appId}}">审核状态</RouterLink><strong>{{app?.name || appId}}</strong>
    <RouterLink v-if="!agreement?.signed" to="/agreement">签署创作者协议后可上传和保存资料</RouterLink>
    <template v-else><div><Upload accept=".zip" :max-count="1" :before-upload="chooseZip" @remove="file=null"><Button :disabled="busy">选择 zip</Button></Upload><p>ZIP 最大 {{PACKAGE_SIZE_LABEL}}</p><Progress :percent="uploadProgress"/></div><PackageForm/>
      <ul><li v-for="(d,i) in [...validationErrors,...validationWarnings]" :key="i">{{d.code}} {{d.path}} {{d.message}}</li></ul>
      <Profile/><div class="flex gap-4"><Upload v-for="slot in (['icon','cover'] as const)" :key="slot" accept="image/png,image/jpeg,image/webp,image/gif" :show-upload-list="false" :before-upload="value=>chooseImage(slot,value)"><Button :disabled="busy">{{slot==='icon'?'上传图标':'上传封面'}}</Button></Upload></div>
    </template>
  </CreatorPage>
</template>
