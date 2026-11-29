<script setup lang="ts">
import {Page} from '@vben/common-ui';
import {defineAsyncComponent} from 'vue';
const Alert=defineAsyncComponent(()=>import('ant-design-vue/es/alert'));
const Spin=defineAsyncComponent(()=>import('ant-design-vue/es/spin'));
defineProps<{title:string;error?:string;notice?:string;loading?:boolean}>();
</script>
<template>
  <Page :title="title"><div class="creator-page grid gap-4 rounded-lg bg-card p-5 text-foreground">
    <Alert v-if="error" type="error" :message="error" show-icon />
    <Alert v-if="notice" type="success" :message="notice" show-icon />
    <Spin v-if="loading" /><slot v-else />
  </div></Page>
</template>
