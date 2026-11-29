<script setup lang="ts">
defineProps<{status:string}>();
const labels:Record<string,string>={draft:'草稿',candidate:'候选',submitted:'待审核',in_review:'审核中',changes_requested:'需修改',failed:'未通过',approved:'已批准',publishing:'发布中',published:'已发布',superseded:'历史版本',suspended:'已暂停',rejected:'已退回'};
</script>
<template><span class="status-tag">{{labels[status]??status}}</span></template>
<style scoped>.status-tag{display:inline-block;padding:2px 8px;border-radius:4px;background:hsl(var(--muted));color:hsl(var(--foreground));white-space:nowrap}</style>
