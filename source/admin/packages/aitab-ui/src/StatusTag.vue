<script setup lang="ts">
defineProps<{status:string}>();
const labels:Record<string,string>={submitted:'待审核',in_review:'审核中',approved:'已批准',published:'已发布',superseded:'历史版本',rejected:'已退回'};
</script>
<template><span class="status-tag">{{labels[status]??status}}</span></template>
<style scoped>.status-tag{display:inline-block;padding:2px 8px;border-radius:4px;background:hsl(var(--muted));color:hsl(var(--foreground));white-space:nowrap}</style>
