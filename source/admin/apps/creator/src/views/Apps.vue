<script setup lang="ts">
import {ref} from 'vue';
import CreatorPage from '../CreatorPage.vue';
import {useCreator} from '../useCreator';
import {platform} from '../session';
import {useVbenForm} from '../../../dashboard/src/adapter/form';
import {useRouter} from 'vue-router';
import {Button,Modal,Table} from 'ant-design-vue';
import {StatusTag} from '@aitab/ui';
import {message, type AppItem} from '../models';
const {agreement, csrf, busy, error, notice, loading, call, initialize} = useCreator();
const router=useRouter(), apps=ref<AppItem[]>([]), createOpen=ref(false);
initialize(async () => { apps.value=(await platform<{items:AppItem[]}>('/creator/apps')).items; });
const columns=[{title:'应用',key:'app'},{title:'状态',key:'status'},{title:'版本',dataIndex:'version'},{title:'分类',dataIndex:'kind'},{title:'操作',key:'actions'}];
const [CreateForm]=useVbenForm({schema:[{fieldName:'name',label:'应用名称',component:'Input',rules:'required',componentProps:{maxlength:120}},{fieldName:'appId',label:'应用 ID',component:'Input',rules:'required'}],handleSubmit:async values=>{
  try { const {name,appId}=values; await call('/creator/apps','POST',{name,appId,kind:'app'});createOpen.value=false;await router.push({name:'upload',params:{appId}}); }
  catch(e){error.value=message(e,'创建失败');}
}});
async function copyGuide(){try {            await navigator.clipboard.writeText(`请按 AiTab 包规范 v3.1 改写我的网页应用，目标是一个可上传的 zip 包。\n规范：https://web.aitab.de/creator/guide/spec.html\n下载 Skill：https://web.aitab.de/creator/guide/skill.zip\n1. 根目录放 aitab.manifest.json 与唯一 index.html，资源全部相对路径。\n2. 不访问外网、不用 fetch/XMLHttpRequest；资源放进包。\n3. 不写内联 script 或行内事件，脚本放外部 .js。\n4. 不用 localStorage、sessionStorage、indexedDB 或 cookie；数据能力按 Skill 说明调用 window.aitab。\n5. 调用平台能力前检查对象与方法，处理失败，不用私有接口或外部请求回退。\n6. 不开新窗口、不跳转、不嵌套 iframe、不下载文件。\n7. 用 node aitab-check.mjs 校验，通过后再打包为 zip。`);
            notice.value = '改写口令已复制';
} catch(e){error.value=message(e,'复制失败');}}
</script>

<template>
<CreatorPage title="我的应用" :error="error" :notice="notice" :loading="loading">
    <div class="flex flex-wrap items-center gap-4"><Button type="primary" :disabled="!agreement?.signed" @click="createOpen=true">新建应用</Button><RouterLink to="/agreement">{{agreement?.version==='draft-0'?'协议草案':'创作者协议'}}</RouterLink><a href="/creator/guide/skill.zip">下载 Skill</a><Button @click="copyGuide">复制 AI 改写口令</Button><a href="/creator/guide/spec.html">规范一页</a><a href="/creator/aitab-check.mjs">校验器</a></div>
    <Table row-key="appId" :columns="columns" :data-source="apps" :pagination="false"><template #bodyCell="{column,record}"><template v-if="column.key==='app'"><img v-if="record.iconUrl" :src="record.iconUrl" alt="" width="32" class="me-2 inline"/>{{record.name}}</template><StatusTag v-else-if="column.key==='status'" :status="record.status || '草稿'"/><div v-else-if="column.key==='actions'" class="flex gap-3"><RouterLink :to="{name:'status',params:{appId:record.appId}}">版本状态</RouterLink><RouterLink :to="{name:'upload',params:{appId:record.appId}}">上传更新</RouterLink></div></template></Table>
    <Modal v-model:open="createOpen" title="新建应用" :footer="null" destroy-on-close><CreateForm/></Modal>
  </CreatorPage>
</template>
