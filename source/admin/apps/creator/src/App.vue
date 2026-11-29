<script setup lang="ts">
import {theme} from '@aitab/ui';
import {ConfigProvider} from 'ant-design-vue';
</script>
<template><ConfigProvider :theme="{token:theme}"><RouterView /></ConfigProvider></template>
