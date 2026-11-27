<script setup lang="ts">
import {onMounted,ref} from 'vue';
import {Page} from '@vben/common-ui';
import {Alert,Button,Table,Tag} from 'ant-design-vue';
import {ddli} from '#/api/ddli';

type Feedback={id:string;username:string;category:'bug'|'suggestion'|'other';content:string;contact:string;version:string;createdAt:number};
type FeedbackPage={items:Feedback[];nextCursor:string|null};
const labels:Record<Feedback['category'],string>={bug:'问题',suggestion:'建议',other:'其他'};
const columns=[{title:'用户',dataIndex:'username',key:'username',width:140},{title:'类型',dataIndex:'category',key:'category',width:90},{title:'反馈内容',dataIndex:'content',key:'content',width:440},{title:'联系方式',dataIndex:'contact',key:'contact',width:180},{title:'版本',dataIndex:'version',key:'version',width:100},{title:'提交时间',dataIndex:'createdAt',key:'createdAt',width:180}];
const rows=ref<Feedback[]>([]),nextCursor=ref<string|null>(null),cursor=ref<string|null>(null),busy=ref(false),error=ref('');
async function load(before:string|null=null){
 if(busy.value)return;busy.value=true;error.value='';
 try{const params=new URLSearchParams({limit:'50'});if(before)params.set('before',before);const data=await ddli<FeedbackPage>('/dtab/admin/feedback?'+params);rows.value=data.items;nextCursor.value=data.nextCursor;cursor.value=before;}
 catch(e){error.value=e instanceof Error?e.message:'加载失败，请重试';}finally{busy.value=false;}
}
onMounted(()=>load());
</script>
<template>
 <Page title="产品反馈">
  <Alert v-if="error" :message="error" type="error" show-icon class="mb-4" />
  <div class="bg-card rounded-lg p-6">
   <div class="mb-4 flex justify-end"><Button :loading="busy" @click="load(cursor)">刷新</Button></div>
   <Table :data-source="rows" :columns="columns" row-key="id" :loading="busy" :pagination="false" :scroll="{x:'max-content'}">
    <template #bodyCell="{column,text}">
     <Tag v-if="column.key==='category'">{{labels[text as Feedback['category']]||text}}</Tag>
     <div v-else-if="column.key==='content'||column.key==='contact'" class="feedback-text">{{text||'—'}}</div>
     <span v-else-if="column.key==='createdAt'">{{new Date(text).toLocaleString()}}</span>
     <span v-else>{{text}}</span>
    </template>
   </Table>
   <div class="mt-3 flex justify-end gap-3"><Button v-if="cursor" :disabled="busy" @click="load()">返回首页</Button><Button v-if="nextCursor" :disabled="busy" @click="load(nextCursor)">下一页</Button></div>
  </div>
 </Page>
</template>
<style scoped>
.feedback-text { white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
