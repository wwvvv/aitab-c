<script setup lang="ts">
import {ref} from 'vue';
import CreatorPage from '../CreatorPage.vue';
import {useCreator} from '../useCreator';
import {platform} from '../session';
import Button from 'ant-design-vue/es/button';
import Checkbox from 'ant-design-vue/es/checkbox';
import {message,type Agreement} from '../models';
const {agreement, csrf, busy, error, notice, loading, call, initialize} = useCreator();
const accepted=ref(false), signing=ref(false);
async function load(){agreement.value=await platform<Agreement>('/creator/agreement');}
initialize();
  async function signAgreement() {
    const current = agreement.value;
    if (!current?.signingOpen || current.signed || !accepted.value || signing.value) return;
    signing.value = true;
    error.value = '';
    try {
      await platform('/creator/agreement', {
        method: 'POST',
        input: { version: current.version, sha256: current.sha256 },
        csrfToken: csrf.value,
      });
      accepted.value = false;
      await load();
      notice.value = '协议签署已记录';
    } catch (e) {
      error.value = message(e, '签署失败，请重试');
    } finally {
      signing.value = false;
    }
  }
</script>

<template>
<CreatorPage title="创作者协议" :error="error" :notice="notice" :loading="loading">
    <article v-if="agreement"><strong>{{ agreement.version }}</strong><pre class="my-5 whitespace-pre-wrap font-sans">{{ agreement.content }}</pre>
      <p v-if="agreement.signed" class="signed-status" role="status">已签署</p>
      <p v-else-if="agreement.version==='draft-0'">协议草案</p>
      <div v-else class="flex flex-wrap items-center gap-4">
        <Checkbox v-model:checked="accepted" :disabled="!agreement.signingOpen">我已阅读当前协议</Checkbox>
        <Button type="primary" :loading="signing" :disabled="!agreement.signingOpen || !accepted" @click="signAgreement">确认签署</Button>
      </div>
    </article>
  </CreatorPage>
</template>

<style>
.creator-page .signed-status { width:fit-content; margin:0; padding:6px 12px; border-radius:4px; font-weight:600; color:#14532d; background:#dcfce7; }
.dark .creator-page .signed-status { color:#dcfce7; background:#14532d; }
</style>
