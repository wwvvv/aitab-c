<script setup lang="ts">
import {ref} from 'vue';
import CreatorPage from '../CreatorPage.vue';
import {useCreator} from '../useCreator';
import {platform} from '../session';
import {useRoute} from 'vue-router';
import {defineAsyncComponent} from 'vue';
const Table=defineAsyncComponent(()=>import('ant-design-vue/es/table'));
import {StatusTag} from '@aitab/ui';
import {record,type Release} from '../models';
const {error, loading, initialize}=useCreator();
const appId=String(useRoute().params.appId);
const releases=ref<Release[]>([]),reviewNotes=ref<Record<string,string>>({});
const columns=[{title:'版本',dataIndex:'version'},{title:'状态',key:'status'},{title:'审核意见',key:'note'},{title:'操作',key:'actions'}];
initialize(async()=>{ releases.value=(await platform<{items:Release[]}>(`/creator/apps/${encodeURIComponent(appId)}/releases`)).items;
        const notes: Record<string, string> = {};
        await Promise.all(releases.value.map(async item => {
          try {
            const response = record(await platform(`/creator/releases/${encodeURIComponent(item.releaseId)}/reviews`));
            const items = Array.isArray(response.items) ? response.items : [];
            notes[item.releaseId] = items.map(value => record(value).comment).filter((value): value is string => typeof value === 'string' && value.length > 0).join('；');
          } catch { /* Keep actual release statuses visible if review history is unavailable. */ }
        }));
        reviewNotes.value = notes;
});
</script>

<template>
<CreatorPage title="审核状态" :error="error" :loading="loading">
    <RouterLink :to="{name:'upload',params:{appId}}">上传更新</RouterLink>
    <Table row-key="releaseId" :columns="columns" :data-source="releases" :pagination="false"><template #bodyCell="{column,record}">
      <StatusTag v-if="column.key==='status'" :status="record.status"/>
      <span v-else-if="column.key==='note'">{{reviewNotes[record.releaseId]}}</span>
      <RouterLink v-else-if="column.key==='actions'" :to="{name:'release',params:{appId,releaseId:record.releaseId}}">候选详情</RouterLink>
    </template></Table>
  </CreatorPage>
</template>
