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
type Review = { reviewId:string; reviewerId:string; decision:string; comment:string; createdAt:string; artifactHash?:string };
const queue=ref<Release[]>([]); const release=ref<Release|null>(null); const reviews=ref<Review[]>([]);
const previewUrl=ref(''); const previewOpen=ref(false); const previewFrame=ref<HTMLIFrameElement|null>(null);
const checks=reactive<Record<string,boolean>>(Object.fromEntries(Array.from({length:8},(_,i)=>[String(i+1),false])));
const deviceNotes=reactive<Record<string,string>>({}); const deviceVerified=reactive<Record<string,boolean>>({});
const checkLabels=['包校验通过（无 errors）','提示项（warnings）已查看','排行榜授权一致','首屏可交互（每台声明设备均已测）','游戏首关可玩（kind=game 必填）','平台能力降级','在声明的每种设备上留实测证据','名称、图标、简介与内容相符'];
const declaredDevices=computed(()=>Object.keys(release.value?.report?.devices||{}));
function date(value?:string|null){return value?new Date(value).toLocaleString():'—';}
async function loadQueue(){const result=await api<{items:Release[]}>('/reviews');queue.value=result.items;}
async function loadDetail(id:string){
 const base=`/releases/${encodeURIComponent(id)}`;
 const [value,result]=await Promise.all([api<{release:Release}>(base),api<{items:Review[]}>(base+'/reviews')]);
 if(detailId.value!==id)return;
 release.value=value.release;reviews.value=result.items||[];
 for(const key of Object.keys(checks))checks[key]=false;
 for(const key of Object.keys(deviceNotes))delete deviceNotes[key];
 for(const key of Object.keys(deviceVerified))delete deviceVerified[key];
 for(const device of declaredDevices.value){deviceNotes[device]='';deviceVerified[device]=false;}
 comment.value='';
}
async function selectRelease(row:Release){await router.push(`/releases/${encodeURIComponent(row.releaseId)}`);}
async function claim(){if(!release.value)return;await run(async()=>{await api(`/reviews/${encodeURIComponent(release.value!.releaseId)}/claim`,'POST',{});await refresh();message.success('已领取审核');});}
async function preview(){const id=release.value?.releaseId;if(!id)return;await run(async()=>{const value=await api<{entryUrl:string}>(`/releases/${encodeURIComponent(id)}/preview`,'POST',{});if(detailId.value!==id)return;previewUrl.value=value.entryUrl;previewOpen.value=true;});}
async function submitDecision(){if(!release.value)return;if(!comment.value.trim()){error.value='请填写审核意见';return;}const deviceEvidence=declaredDevices.value.filter(device=>deviceVerified[device]&&deviceNotes[device]?.trim()).map(device=>({device,passed:true,notes:deviceNotes[device].trim()}));if(decision.value==='approve'){const required=release.value.manifest?.kind==='game'?[1,2,3,4,5,6,7,8]:[1,2,3,4,6,7,8];const missing=required.filter(key=>!checks[String(key)]);const devicesMissing=declaredDevices.value.filter(device=>!deviceVerified[device]||!deviceNotes[device]?.trim());if((release.value.report?.errors||[]).length){error.value='上传报告仍有包校验错误，不能批准。';return;}if(release.value.report?.hasSubmitScore&&!release.value.nicknameAuth){error.value='检测到排行榜调用，但包未启用头像昵称授权，不能批准。';return;}if(missing.length||devicesMissing.length){error.value=missing.length?'请完成所有适用的审核清单项。':`请补全这些设备的实测说明并人工确认：${devicesMissing.join('、')}`;return;}}await run(async()=>{await api(`/releases/${encodeURIComponent(release.value!.releaseId)}/decision`,'POST',{decision:decision.value,comment:comment.value,checklist:{...checks},deviceEvidence});message.success('审核意见已提交');await refresh();});}
function closePreview(){previewOpen.value=false;previewUrl.value='';if(previewFrame.value)previewFrame.value.src='about:blank';}
watch(detailId,()=>{closePreview();release.value=null;reviews.value=[];if(session.value&&canReview.value)void refresh();});
const decision=ref('approve'); const comment=ref('');
async function refresh(){loading.value=true;try{await loadQueue();if(detailId.value)await loadDetail(detailId.value);}catch(e){error.value=e instanceof Error?e.message:"读取失败";}finally{loading.value=false;}}
onMounted(refresh);
</script>
<template><Page><Alert v-if="error" type="error" :message="error"/><Spin :spinning="loading">
      <section v-if="canReview" class="workspace">
        <aside class="queue-pane"><div class="pane-heading"><div><h2>待审核</h2><span>{{queue.length}} 个候选版本</span></div></div>
          <ReleaseGrid :rows="queue" @select="selectRelease"/>
        </aside>
        <section class="detail-pane">
          <template v-if="release">
            <div class="detail-heading"><div><h2>版本 {{release.version}}</h2><p>{{release.appId}} <span>·</span> {{release.channel}}</p></div><Space><Button :disabled="busy" @click="preview">预览候选包</Button><Button v-if="canReview&&release.status==='submitted'" type="primary" :loading="busy" @click="claim">领取审核</Button></Space></div>
            <Descriptions bordered size="small" :column="2"><Descriptions.Item label="发布状态"><Tag>{{release.status}}</Tag></Descriptions.Item><Descriptions.Item label="提交时间">{{date(release.submittedAt)}}</Descriptions.Item><Descriptions.Item label="包大小">{{formatBytes(release.packageBytes)}}</Descriptions.Item><Descriptions.Item label="发布时间">{{date(release.publishedAt)}}</Descriptions.Item><Descriptions.Item label="构件摘要" :span="2"><code>{{release.artifactHash||'—'}}</code></Descriptions.Item><Descriptions.Item label="清单摘要" :span="2"><code>{{release.manifestHash||'—'}}</code></Descriptions.Item></Descriptions>
            <div class="report-grid"><section><h3>上传报告</h3><pre>{{JSON.stringify(release.report||{},null,2)}}</pre></section><section><h3>应用清单</h3><pre>{{JSON.stringify(release.manifest||{},null,2)}}</pre></section></div>
            <section v-if="canReview&&['submitted','in_review'].includes(release.status)" class="action-section"><h3>审核结论</h3><div class="automatic-results"><div><strong>包校验</strong><span>{{(release.report?.errors||[]).length===0?'未发现错误':'发现错误'}}</span><pre>{{JSON.stringify(release.report?.errors||[],null,2)}}</pre></div><div><strong>提示项</strong><span>{{(release.report?.warnings||[]).length}} 项</span><pre>{{JSON.stringify(release.report?.warnings||[],null,2)}}</pre></div><div><strong>排行榜授权</strong><span>{{release.report?.hasSubmitScore?(release.nicknameAuth?'已授权':'缺少授权'):'未检测到 submitScore'}}</span></div></div><p class="hint">逐项核对报告，并对每台声明设备填写实际测试说明、人工确认后再批准。</p><div class="checklist"><label v-for="(label,index) in checkLabels" v-show="index!==4||release.manifest?.kind==='game'" :key="index" class="check-row"><Checkbox v-model:checked="checks[String(index+1)]"/><span>{{label}}</span></label></div><section v-if="declaredDevices.length" class="device-evidence"><h4>声明设备实测证据</h4><div v-for="device in declaredDevices" :key="device" class="device-row"><strong>{{device}}</strong><Input v-model:value="deviceNotes[device]" :maxlength="1000" placeholder="填写实际测试结果、操作路径或异常说明"/><Checkbox v-model:checked="deviceVerified[device]">我已在此设备上实际测试</Checkbox></div></section><div class="decision-row"><Select v-model:value="decision" :options="[{value:'approve',label:'批准'},{value:'request_changes',label:'要求修改'},{value:'reject',label:'拒绝'}]"/><Input.TextArea v-model:value="comment" :rows="3" :maxlength="4000" placeholder="必填审核意见" show-count/><Button type="primary" :danger="decision!=='approve'" :disabled="busy" @click="submitDecision">提交审核结论</Button></div></section>
            <section v-if="previewOpen" class="action-section"><div class="preview-heading"><h3>受控候选预览</h3><Button size="small" @click="closePreview">关闭预览</Button></div><iframe ref="previewFrame" :src="previewUrl" title="候选版本受控预览" sandbox="allow-scripts" referrerpolicy="no-referrer" class="preview-frame"></iframe></section>
          </template>
          <div v-else class="detail-empty"><h2>选择一个候选版本</h2></div>
        </section>
      </section>
</Spin></Page></template>
