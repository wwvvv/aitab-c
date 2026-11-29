<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { Alert, Button, Checkbox, Descriptions, Input, message, Select, Space, Spin, Table, Tag } from 'ant-design-vue';
type Release = { releaseId:string; appId:string; version:string; channel:string; status:string; artifactHash?:string; manifestHash?:string; nicknameAuth?:boolean; packageBytes?:number|null; manifest?:Record<string,unknown>|null; report?:Record<string,any>|null; submittedAt?:string|null; publishedAt?:string|null };
import {api, session, canReview, canPublish} from "../session";
import {formatBytes} from "@aitab/ui";
import ReleaseGrid from './ReleaseGrid.vue';
import {Page} from "@vben/common-ui";
const route=useRoute(); const router=useRouter();
const busy=ref(false); const loading=ref(true); const error=ref(''); const detailId=computed(()=>String(route.params.releaseId||''));
async function run(action:()=>Promise<void>){if(busy.value)return;busy.value=true;error.value='';try{await action();}catch(e){error.value=e instanceof Error?e.message:'操作失败';}finally{busy.value=false;}}
type Publication = Pick<Release,'releaseId'|'appId'|'version'|'channel'|'status'> & {suspended?:boolean};
const filterAppId=ref(''); const filterChannel=ref('');
const suspendReason=ref(''); const publicationEvents=ref<{eventId:string;action:string;actorId:string;detail:unknown;createdAt:string}[]>([]);
const publicationSuspended=computed(()=>selectedPublication.value?.suspended===true);
const canSuspend=computed(()=>canPublish.value&&selectedPublication.value?.suspended===false);
const canResume=computed(()=>canPublish.value&&selectedPublication.value?.suspended===true);
const publicationColumns=[{title:'应用版本',key:'release',width:180},{title:'应用 ID',dataIndex:'appId',ellipsis:true},{title:'状态',key:'status',width:120},{title:'',key:'action',width:96}];
const filteredPublications=computed(()=>publications.value.filter(item=>(!filterAppId.value.trim()||item.appId.toLowerCase().includes(filterAppId.value.trim().toLowerCase()))&&(!filterChannel.value.trim()||item.channel.toLowerCase().includes(filterChannel.value.trim().toLowerCase()))));
async function loadPublications(){const value=await api<{items:Publication[]}>('/publications');publications.value=value.items||[];if(selectedPublication.value)selectedPublication.value=publications.value.find(item=>item.releaseId===selectedPublication.value?.releaseId)||null;}
async function loadPublicationEvents(appId:string){const value=await api<{items:typeof publicationEvents.value}>(`/apps/${encodeURIComponent(appId)}/events`);if(selectedPublication.value?.appId===appId)publicationEvents.value=value.items;}
function selectPublication(item:Publication){selectedPublication.value=item;rollbackReason.value='';publishReason.value='';suspendReason.value='';publicationEvents.value=[];void loadPublicationEvents(item.appId).catch(e=>{error.value=e instanceof Error?e.message:'无法读取应用操作记录';});}
async function changeSuspension(suspend:boolean){const item=selectedPublication.value;if(!item||!canPublish.value||!suspendReason.value.trim())return;await run(async()=>{const result=await api<{suspended:boolean}>(`/apps/${encodeURIComponent(item.appId)}/${suspend?'suspend':'resume'}`,'POST',{reason:suspendReason.value.trim()});if(result.suspended!==suspend)throw new Error('服务器未确认应用暂停状态');suspendReason.value='';await refresh();message.success(suspend?'应用已暂停':'应用已恢复');});}
async function publishSelected(){const item=selectedPublication.value;if(!item||item.status!=='approved')return;await run(async()=>{await api(`/releases/${encodeURIComponent(item.releaseId)}/publish`,'POST',{reason:publishReason.value});message.success('版本已发布');await refresh();});}
async function rollbackSelected(){const item=selectedPublication.value;if(!item||item.status!=='superseded')return;await run(async()=>{await api(`/apps/${encodeURIComponent(item.appId)}/rollback`,'POST',{channel:item.channel,version:item.version,reason:rollbackReason.value});message.success(`已回退至 ${item.version}`);await refresh();});}
const publications=ref<Publication[]>([]); const selectedPublication=ref<Publication|null>(null);
const decision=ref('approve'); const comment=ref(''); const publishReason=ref(''); const rollbackReason=ref('');
async function refresh(){loading.value=true;try{await loadPublications();if(selectedPublication.value)await loadPublicationEvents(selectedPublication.value.appId);}catch(e){error.value=e instanceof Error?e.message:"读取失败";}finally{loading.value=false;}}
onMounted(refresh);
</script>
<template><Page><Alert v-if="error" type="error" :message="error"/><Spin :spinning="loading">
      <section v-if="canPublish" class="workspace">
        <aside class="queue-pane"><div class="pane-heading"><div><h2>可发布与历史版本</h2><span>{{filteredPublications.length}} 个匹配版本</span></div></div><div class="publication-filters"><Input v-model:value="filterAppId" placeholder="按应用 ID 筛选"/><Input v-model:value="filterChannel" placeholder="按通道筛选"/></div>
          <ReleaseGrid :rows="filteredPublications" @select="selectPublication"/>
        </aside>
        <section class="detail-pane">
          <template v-if="selectedPublication"><div class="detail-heading"><div><h2>{{selectedPublication.appId}} · {{selectedPublication.version}}</h2><p>{{selectedPublication.channel}} <span>·</span> {{selectedPublication.status==='superseded'?'历史版本':selectedPublication.status==='approved'?'已批准':'当前发布'}}</p><p>暂停状态：{{selectedPublication.suspended===true?'已暂停':selectedPublication.suspended===false?'运行中':'状态未知'}}</p></div><Tag :color="selectedPublication.status==='approved'?'processing':selectedPublication.status==='superseded'?'warning':'success'">{{selectedPublication.status==='superseded'?'历史版本':selectedPublication.status==='approved'?'已批准':'当前发布'}}</Tag></div><Descriptions bordered size="small" :column="2"><Descriptions.Item label="应用 ID">{{selectedPublication.appId}}</Descriptions.Item><Descriptions.Item label="版本">{{selectedPublication.version}}</Descriptions.Item><Descriptions.Item label="发布通道">{{selectedPublication.channel}}</Descriptions.Item><Descriptions.Item label="版本状态">{{selectedPublication.status}}</Descriptions.Item></Descriptions><section class="action-section"><h3>应用运行控制</h3><p class="hint">暂停后该应用所有通道和版本都不能运行。</p><div class="inline-action"><Input v-model:value="suspendReason" :placeholder="publicationSuspended?'恢复原因':'暂停原因'"/><Button v-if="canSuspend" danger :disabled="busy||!suspendReason.trim()" @click="changeSuspension(true)">暂停整个应用</Button><Button v-else-if="canResume" type="primary" :disabled="busy||!suspendReason.trim()" @click="changeSuspension(false)">恢复整个应用</Button><Button v-else disabled>状态未知，不能操作</Button></div></section><section class="action-section"><h3>发布</h3><p class="hint">仅对已批准的版本执行发布。</p><div class="inline-action"><Input v-model:value="publishReason" placeholder="发布备注（可选）"/><Button type="primary" :disabled="busy||selectedPublication.status!=='approved'" @click="publishSelected">发布此版本</Button></div></section><section class="action-section"><h3>回退到所选历史版本</h3><p class="hint">回退只切换当前通道的稳定版本，保留发布记录。</p><div class="inline-action"><Input v-model:value="rollbackReason" placeholder="回退原因（可选）"/><Button danger :disabled="busy||selectedPublication.status!=='superseded'" @click="rollbackSelected">回退至 {{selectedPublication.version}}</Button></div></section><section class="action-section"><h3>应用操作记录</h3><Table :data-source="publicationEvents" :pagination="{pageSize:8,showSizeChanger:false}" row-key="eventId" size="small"><Table.Column title="操作" data-index="action"/><Table.Column title="操作人" data-index="actorId"/><Table.Column title="时间" data-index="createdAt"/><Table.Column title="详情" key="detail"><template #default="{record}">{{JSON.stringify(record.detail)}}</template></Table.Column></Table></section></template>
          <div v-else class="detail-empty"><h2>选择一个版本</h2></div>
        </section>
      </section>
</Spin></Page></template>
