<script setup lang="ts">
import { ref } from 'vue';
import Modal from 'ant-design-vue/es/modal';
import Alert from 'ant-design-vue/es/alert';
import { message } from '../models';

const open = defineModel<boolean>('open', { required: true });
const props = defineProps<{ save: (name: string, appId: string) => Promise<void> }>();
import { useVbenForm } from '@aitab/ui/form';
const { useVbenForm } = await import('../form');
const [CreateForm] = useVbenForm({
  schema: [
    { fieldName: 'name', label: '应用名称', component: 'Input', rules: 'required', componentProps: { maxlength: 120 } },
    { fieldName: 'appId', label: '应用 ID', component: 'Input', rules: 'required' },
  ],
  handleSubmit: async ({ name, appId }) => {
    error.value = '';
    try {
      await props.save(name, appId);
      open.value = false;
    } catch (cause) {
      error.value = message(cause, '创建失败');
    }
  },
});
</script>

<template>
  <Modal v-model:open="open" title="新建应用" :footer="null" destroy-on-close>
    <Alert v-if="error" :message="error" type="error" show-icon />
    <CreateForm />
  </Modal>
</template>
