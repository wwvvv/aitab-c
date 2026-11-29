<script setup lang="ts">
import { computed } from 'vue';
import { theme as brand } from '@aitab/ui';
import { usePreferences } from '@vben/preferences';
import ConfigProvider from 'ant-design-vue/es/config-provider';
import antdTheme from 'ant-design-vue/es/theme';

const { isDark } = usePreferences();
const theme = computed(() => ({
  algorithm: isDark.value ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
  token: {
    ...brand,
    colorLink: isDark.value ? '#91b5ff' : brand.colorPrimary,
    colorTextPlaceholder: isDark.value ? '#a5adba' : '#626b78',
  },
}));
</script>

<template>
  <ConfigProvider :theme="theme"><slot /></ConfigProvider>
</template>
