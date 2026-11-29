<script setup lang="ts">
defineProps<{status:string}>();
const labels:Record<string,string>={draft:'草稿',candidate:'候选',submitted:'待审核',in_review:'审核中',changes_requested:'需修改',failed:'未通过',approved:'已批准',publishing:'发布中',published:'已发布',superseded:'历史版本',suspended:'已暂停',rejected:'已退回'};
const tones: Record<string, string> = {
  candidate: 'candidate', submitted: 'review', in_review: 'review', approved: 'review', publishing: 'review',
  published: 'published', rejected: 'rejected', failed: 'rejected', changes_requested: 'rejected',
  superseded: 'history', suspended: 'history',
};
</script>
<template><span class="aitab-status-tag" :data-tone="tones[status] || 'neutral'">{{labels[status]??status}}</span></template>
<style>
.aitab-status-tag { display:inline-block; padding:2px 8px; border-radius:4px; white-space:nowrap; color:#334155; background:#e2e8f0; }
.aitab-status-tag[data-tone="candidate"] { color:#3730a3; background:#e0e7ff; }
.aitab-status-tag[data-tone="review"] { color:#78350f; background:#fef3c7; }
.aitab-status-tag[data-tone="published"] { color:#14532d; background:#dcfce7; }
.aitab-status-tag[data-tone="rejected"] { color:#881337; background:#ffe4e6; }
.aitab-status-tag[data-tone="history"] { color:#52525b; background:#f4f4f5; }
.dark .aitab-status-tag { color:#e2e8f0; background:#334155; }
.dark .aitab-status-tag[data-tone="candidate"] { color:#e0e7ff; background:#312e81; }
.dark .aitab-status-tag[data-tone="review"] { color:#fef3c7; background:#78350f; }
.dark .aitab-status-tag[data-tone="published"] { color:#dcfce7; background:#14532d; }
.dark .aitab-status-tag[data-tone="rejected"] { color:#ffe4e6; background:#881337; }
.dark .aitab-status-tag[data-tone="history"] { color:#e4e4e7; background:#3f3f46; }
</style>
