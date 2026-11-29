<script setup lang="ts">
import {ref} from 'vue';
import CreatorPage from '../CreatorPage.vue';
import {useCreator} from '../useCreator';
import {platform} from '../session';
import {useVbenForm} from '@aitab/ui/form';
import {useRoute} from 'vue-router';
import Button from 'ant-design-vue/es/button';
import {StatusTag,formatBytes} from '@aitab/ui';
import {record,message,type Release} from '../models';
import Descriptions from 'ant-design-vue/es/descriptions';
const {agreement, csrf, busy, error, notice, loading, call, initialize} = useCreator();
const route=useRoute(), appId=String(route.params.appId), releaseId=String(route.params.releaseId);
const release=ref<Release>(), nicknameAuth=ref(false), previewUrl=ref(''),qrUrl=ref('');
const [Permissions,form]=useVbenForm({schema:[{fieldName:'nicknameAuth',label:'允许使用用户头像昵称',component:'Checkbox'}],handleSubmit:async values=>{nicknameAuth.value=values.nicknameAuth===true;await saveCandidate();}});
async function load(){release.value=await platform<Release>(`/creator/releases/${encodeURIComponent(releaseId)}`);void form.setValues({nicknameAuth:release.value.nicknameAuth});}
initialize(load);
  async function saveCandidate() {
    if (!release.value) return;
    busy.value = true;
    try {
      await call(`/creator/releases/${encodeURIComponent(release.value.releaseId)}`, 'PUT', { nicknameAuth: nicknameAuth.value });
      notice.value = '授权设置已保存';
    } catch (e) {
      error.value = message(e, '保存失败');
    } finally {
      busy.value = false;
    }
  }

  async function makeQr(value: string) {
    const {default:QRCode}=await import('qrcode');
    return QRCode.toDataURL(value, { width: 240, margin: 1, errorCorrectionLevel: 'M' });
  }

  async function makePreview() {
    if (!release.value) return;
    busy.value = true;
    previewUrl.value = '';
    qrUrl.value = '';
    try {
      const result = record(await call(`/creator/releases/${encodeURIComponent(release.value.releaseId)}/preview-tickets`, 'POST', { role: 'creator' }));
      previewUrl.value = typeof result.previewUrl === 'string' ? result.previewUrl : '';
      qrUrl.value = previewUrl.value ? await makeQr(previewUrl.value) : '';
      notice.value = previewUrl.value ? '预览票据已创建' : '服务未返回预览地址';
    } catch (e: unknown) {
      error.value = message(e, '预览票据创建失败');
    } finally {
      busy.value = false;
    }
  }

  async function submit() {
    if (!release.value) return;
    busy.value = true;
    try {
      await call(`/creator/releases/${encodeURIComponent(release.value.releaseId)}/submit`);
      notice.value = '已提交审核';
      await load();
    } catch (e: unknown) {
      error.value = message(e, '提交失败');
    } finally {
      busy.value = false;
    }
  }
</script>

<template>
<CreatorPage title="候选详情" :error="error" :notice="notice" :loading="loading">
    <template v-if="release"><RouterLink :to="{name:'status',params:{appId}}">审核状态</RouterLink>
      <div class="flex gap-3"><strong>{{release.version}}</strong><StatusTag :status="release.status"/></div>
      <Descriptions bordered size="small" :column="{xs:1,sm:2}">
        <Descriptions.Item label="名称">{{release.manifest?.name || '—'}}</Descriptions.Item>
        <Descriptions.Item label="包大小">{{formatBytes(release.packageBytes)}}</Descriptions.Item>
        <Descriptions.Item label="入口">{{release.manifest?.entry || '—'}}</Descriptions.Item>
        <Descriptions.Item label="设备">{{Object.keys(release.manifest?.devices || {}).join('、') || '—'}}</Descriptions.Item>
      </Descriptions>
      <ul><li v-for="(d,i) in [...(release.report?.errors || []), ...(release.report?.warnings || [])]" :key="i">{{d.code}} {{d.path}} {{d.message}}</li></ul>
      <Permissions v-if="agreement?.signed"/><div class="flex gap-3"><Button :disabled="busy || !release.packageBytes || !agreement?.signed" @click="makePreview">预览并生成二维码</Button><Button type="primary" :disabled="busy || !release.packageBytes || !agreement?.signed || release.status!=='candidate'" @click="submit">提交审核</Button></div>
      <a v-if="previewUrl" :href="previewUrl">在本页打开预览票据</a><img v-if="qrUrl" :src="qrUrl" width="240" alt="预览二维码"/>
    </template>
  </CreatorPage>
</template>
