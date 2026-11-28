<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { Alert, Button, Checkbox, Descriptions, Input, message, Select, Space, Spin, Table, Tag } from 'ant-design-vue';

type Release = { releaseId:string; appId:string; version:string; channel:string; status:string; artifactHash?:string; manifestHash?:string; packageBytes?:number|null; manifest?:Record<string,unknown>|null; report?:Record<string,any>|null; submittedAt?:string|null; publishedAt?:string|null };
type Review = { reviewId:string; reviewerId:string; decision:string; comment:string; createdAt:string; artifactHash?:string };
type Publication = Pick<Release,'releaseId'|'appId'|'version'|'channel'|'status'> & {suspended?:boolean};
const API='/open/api/v1';
const route=useRoute(); const router=useRouter();
const session=ref<{actor?:{id?:string;roles?:string[]};csrfToken:string}|null>(null);
const queue=ref<Release[]>([]); const release=ref<Release|null>(null); const reviews=ref<Review[]>([]);
const publications=ref<Publication[]>([]); const selectedPublication=ref<Publication|null>(null); const activeTab=ref<'review'|'publish'>('review');
const filterAppId=ref(''); const filterChannel=ref('');
const busy=ref(false); const loading=ref(true); const error=ref(''); const detailId=computed(()=>String(route.params.releaseId||''));
const previewUrl=ref(''); const previewOpen=ref(false); const previewFrame=ref<HTMLIFrameElement|null>(null);
const canReview=computed(()=>session.value?.actor?.roles?.some(role=>['app_reviewer','platform_admin'].includes(role))??false);
const canPublish=computed(()=>session.value?.actor?.roles?.some(role=>['platform_admin','operations'].includes(role))??false);
const checks=reactive<Record<string,boolean>>(Object.fromEntries(Array.from({length:8},(_,i)=>[String(i+1),false])));
const deviceNotes=reactive<Record<string,string>>({}); const deviceVerified=reactive<Record<string,boolean>>({});
const decision=ref('approve'); const comment=ref(''); const publishReason=ref(''); const rollbackReason=ref('');
const suspendReason=ref(''); const publicationEvents=ref<{eventId:string;action:string;actorId:string;detail:unknown;createdAt:string}[]>([]);
const publicationSuspended=computed(()=>selectedPublication.value?.suspended===true);
const canSuspend=computed(()=>canPublish.value&&selectedPublication.value?.suspended===false);
const canResume=computed(()=>canPublish.value&&selectedPublication.value?.suspended===true);
const columns=[{title:'应用版本',key:'release',width:180},{title:'应用 ID',dataIndex:'appId',ellipsis:true},{title:'状态',key:'status',width:125},{title:'提交时间',key:'submittedAt',width:180},{title:'',key:'action',width:96}];
const publicationColumns=[{title:'应用版本',key:'release',width:180},{title:'应用 ID',dataIndex:'appId',ellipsis:true},{title:'状态',key:'status',width:120},{title:'',key:'action',width:96}];
const checkLabels=['包校验通过（无 errors）','提示项（warnings）已查看','排行榜授权一致','首屏可交互（每台声明设备均已测）','游戏首关可玩（kind=game 必填）','平台能力降级','在声明的每种设备上留实测证据','名称、图标、简介与内容相符'];
const declaredDevices=computed(()=>Object.keys(release.value?.report?.devices||{}));
const filteredPublications=computed(()=>publications.value.filter(item=>(!filterAppId.value.trim()||item.appId.toLowerCase().includes(filterAppId.value.trim().toLowerCase()))&&(!filterChannel.value.trim()||item.channel.toLowerCase().includes(filterChannel.value.trim().toLowerCase()))));
async function api<T>(path:string,method='GET',body?:unknown):Promise<T>{
 const headers:Record<string,string>={Accept:'application/json'};
 if(body!==undefined){headers['Content-Type']='application/json';headers['X-CSRF-Token']=session.value?.csrfToken||'';}
 const response=await fetch(`${API}${path}`,{method,headers,credentials:'same-origin',cache:'no-store',redirect:'error',...(body===undefined?{}:{body:JSON.stringify(body)})});
 const result=await response.json().catch(()=>null);
 if(!response.ok)throw new Error(result?.error?.message||`请求失败 (${response.status})`);
 return result.data as T;
}
function date(value?:string|null){return value?new Date(value).toLocaleString():'—';}
async function loadQueue(){const result=await api<{items:Release[]}>('/reviews');queue.value=result.items;}
async function loadPublications(){const value=await api<{items:Publication[]}>('/publications');publications.value=value.items||[];if(selectedPublication.value)selectedPublication.value=publications.value.find(item=>item.releaseId===selectedPublication.value?.releaseId)||null;}
async function loadPublicationEvents(appId:string){const value=await api<{items:typeof publicationEvents.value}>(`/apps/${encodeURIComponent(appId)}/events`);if(selectedPublication.value?.appId===appId)publicationEvents.value=value.items;}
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
async function refresh(){loading.value=true;error.value='';try{if(canReview.value)await loadQueue();if(canPublish.value)await loadPublications();if(canPublish.value&&selectedPublication.value)await loadPublicationEvents(selectedPublication.value.appId);if(detailId.value&&canReview.value)await loadDetail(detailId.value);else release.value=null;}catch(e){error.value=e instanceof Error?e.message:'加载审核数据失败';}finally{loading.value=false;}}
async function run(action:()=>Promise<void>){if(busy.value)return;busy.value=true;error.value='';try{await action();}catch(e){error.value=e instanceof Error?e.message:'操作失败';}finally{busy.value=false;}}
async function selectRelease(row:Release){await router.push(`/releases/${encodeURIComponent(row.releaseId)}`);}
async function claim(){if(!release.value)return;await run(async()=>{await api(`/reviews/${encodeURIComponent(release.value!.releaseId)}/claim`,'POST',{});await refresh();message.success('已领取审核');});}
async function preview(){const id=release.value?.releaseId;if(!id)return;await run(async()=>{const value=await api<{entryUrl:string}>(`/releases/${encodeURIComponent(id)}/preview`,'POST',{});if(detailId.value!==id)return;previewUrl.value=value.entryUrl;previewOpen.value=true;});}
async function submitDecision(){if(!release.value)return;if(!comment.value.trim()){error.value='请填写审核意见';return;}const deviceEvidence=declaredDevices.value.filter(device=>deviceVerified[device]&&deviceNotes[device]?.trim()).map(device=>({device,passed:true,notes:deviceNotes[device].trim()}));if(decision.value==='approve'){const required=release.value.manifest?.kind==='game'?[1,2,3,4,5,6,7,8]:[1,2,3,4,6,7,8];const missing=required.filter(key=>!checks[String(key)]);const devicesMissing=declaredDevices.value.filter(device=>!deviceVerified[device]||!deviceNotes[device]?.trim());if((release.value.report?.errors||[]).length){error.value='上传报告仍有包校验错误，不能批准。';return;}if(release.value.report?.hasSubmitScore&&!release.value.nicknameAuth){error.value='检测到排行榜调用，但包未启用头像昵称授权，不能批准。';return;}if(missing.length||devicesMissing.length){error.value=missing.length?'请完成所有适用的审核清单项。':`请补全这些设备的实测说明并人工确认：${devicesMissing.join('、')}`;return;}}await run(async()=>{await api(`/releases/${encodeURIComponent(release.value!.releaseId)}/decision`,'POST',{decision:decision.value,comment:comment.value,checklist:{...checks},deviceEvidence});message.success('审核意见已提交');await refresh();});}
function selectPublication(item:Publication){selectedPublication.value=item;rollbackReason.value='';publishReason.value='';suspendReason.value='';publicationEvents.value=[];void loadPublicationEvents(item.appId).catch(e=>{error.value=e instanceof Error?e.message:'无法读取应用操作记录';});}
async function changeSuspension(suspend:boolean){const item=selectedPublication.value;if(!item||!canPublish.value||!suspendReason.value.trim())return;await run(async()=>{const result=await api<{suspended:boolean}>(`/apps/${encodeURIComponent(item.appId)}/${suspend?'suspend':'resume'}`,'POST',{reason:suspendReason.value.trim()});if(result.suspended!==suspend)throw new Error('服务器未确认应用暂停状态');suspendReason.value='';await refresh();message.success(suspend?'应用已暂停':'应用已恢复');});}
async function publishSelected(){const item=selectedPublication.value;if(!item||item.status!=='approved')return;await run(async()=>{await api(`/releases/${encodeURIComponent(item.releaseId)}/publish`,'POST',{reason:publishReason.value});message.success('版本已发布');await refresh();});}
async function rollbackSelected(){const item=selectedPublication.value;if(!item||item.status!=='superseded')return;await run(async()=>{await api(`/apps/${encodeURIComponent(item.appId)}/rollback`,'POST',{channel:item.channel,version:item.version,reason:rollbackReason.value});message.success(`已回退至 ${item.version}`);await refresh();});}
function closePreview(){previewOpen.value=false;previewUrl.value='';if(previewFrame.value)previewFrame.value.src='about:blank';}
watch(detailId,()=>{closePreview();release.value=null;reviews.value=[];if(session.value&&canReview.value)void refresh();});
onMounted(async()=>{try{session.value=await api<{actor?:{id?:string;roles?:string[]};csrfToken:string}>('/session');if(!session.value.actor?.roles?.length)throw new Error('当前会话没有管理角色');activeTab.value=canReview.value?'review':'publish';await refresh();}catch(e){error.value=e instanceof Error?e.message:'无法读取受保护的审核会话';loading.value=false;}});
</script>

<template>
  <main class="open-shell">
    <header class="topbar"><h1>应用发布审核</h1><div class="identity"><span>{{session?.actor?.id||'验证会话中'}}</span><Button :disabled="busy||loading" @click="refresh">刷新</Button></div></header>
    <Alert v-if="error" class="notice" type="error" show-icon :message="error" />
    <Alert v-if="session&&!canReview&&!canPublish" class="notice" type="error" show-icon message="当前会话没有审核或发布权限。" />
    <Spin :spinning="loading">
      <nav class="tabbar"><Button v-if="canReview" :type="activeTab==='review'?'primary':'default'" @click="activeTab='review'">审核队列</Button><Button v-if="canPublish" :type="activeTab==='publish'?'primary':'default'" @click="activeTab='publish'">发布与回退</Button></nav>
      <section v-if="activeTab==='review'&&canReview" class="workspace">
        <aside class="queue-pane"><div class="pane-heading"><div><h2>待审核</h2><span>{{queue.length}} 个候选版本</span></div></div>
          <Table :columns="columns" :data-source="queue" :pagination="{pageSize:10,showSizeChanger:false}" row-key="releaseId" size="middle" :custom-row="(record:Release)=>({onClick:()=>selectRelease(record)})">
            <template #bodyCell="{column,record}">
              <template v-if="column.key==='release'"><strong>{{record.appId}}</strong><div class="subline">v{{record.version}} · {{record.channel}}</div></template>
              <Tag v-else-if="column.key==='status'" color="processing">{{record.status}}</Tag>
              <span v-else-if="column.key==='submittedAt'">{{date(record.submittedAt)}}</span>
              <Button v-else-if="column.key==='action'" size="small" @click.stop="selectRelease(record)">查看</Button>
            </template>
            <template #emptyText><div class="empty">暂无待审核版本</div></template>
          </Table>
        </aside>
        <section class="detail-pane">
          <template v-if="release">
            <div class="detail-heading"><div><h2>版本 {{release.version}}</h2><p>{{release.appId}} <span>·</span> {{release.channel}}</p></div><Space><Button :disabled="busy" @click="preview">预览候选包</Button><Button v-if="canReview&&release.status==='submitted'" type="primary" :loading="busy" @click="claim">领取审核</Button></Space></div>
            <Descriptions bordered size="small" :column="2"><Descriptions.Item label="发布状态"><Tag>{{release.status}}</Tag></Descriptions.Item><Descriptions.Item label="提交时间">{{date(release.submittedAt)}}</Descriptions.Item><Descriptions.Item label="包大小">{{release.packageBytes==null?'—':`${(release.packageBytes/1024/1024).toFixed(2)} MiB`}}</Descriptions.Item><Descriptions.Item label="发布时间">{{date(release.publishedAt)}}</Descriptions.Item><Descriptions.Item label="构件摘要" :span="2"><code>{{release.artifactHash||'—'}}</code></Descriptions.Item><Descriptions.Item label="清单摘要" :span="2"><code>{{release.manifestHash||'—'}}</code></Descriptions.Item></Descriptions>
            <div class="report-grid"><section><h3>上传报告</h3><pre>{{JSON.stringify(release.report||{},null,2)}}</pre></section><section><h3>应用清单</h3><pre>{{JSON.stringify(release.manifest||{},null,2)}}</pre></section></div>
            <section v-if="canReview&&['submitted','in_review'].includes(release.status)" class="action-section"><h3>审核结论</h3><div class="automatic-results"><div><strong>包校验</strong><span>{{(release.report?.errors||[]).length===0?'未发现错误':'发现错误'}}</span><pre>{{JSON.stringify(release.report?.errors||[],null,2)}}</pre></div><div><strong>提示项</strong><span>{{(release.report?.warnings||[]).length}} 项</span><pre>{{JSON.stringify(release.report?.warnings||[],null,2)}}</pre></div><div><strong>排行榜授权</strong><span>{{release.report?.hasSubmitScore?(release.nicknameAuth?'已授权':'缺少授权'):'未检测到 submitScore'}}</span></div></div><p class="hint">逐项核对报告，并对每台声明设备填写实际测试说明、人工确认后再批准。</p><div class="checklist"><label v-for="(label,index) in checkLabels" v-show="index!==4||release.manifest?.kind==='game'" :key="index" class="check-row"><Checkbox v-model:checked="checks[String(index+1)]"/><span>{{label}}</span></label></div><section v-if="declaredDevices.length" class="device-evidence"><h4>声明设备实测证据</h4><div v-for="device in declaredDevices" :key="device" class="device-row"><strong>{{device}}</strong><Input v-model:value="deviceNotes[device]" :maxlength="1000" placeholder="填写实际测试结果、操作路径或异常说明"/><Checkbox v-model:checked="deviceVerified[device]">我已在此设备上实际测试</Checkbox></div></section><div class="decision-row"><Select v-model:value="decision" :options="[{value:'approve',label:'批准'},{value:'request_changes',label:'要求修改'},{value:'reject',label:'拒绝'}]"/><Input.TextArea v-model:value="comment" :rows="3" :maxlength="4000" placeholder="必填审核意见" show-count/><Button type="primary" :danger="decision!=='approve'" :disabled="busy" @click="submitDecision">提交审核结论</Button></div></section>
            <section v-if="previewOpen" class="action-section"><div class="preview-heading"><h3>受控候选预览</h3><Button size="small" @click="closePreview">关闭预览</Button></div><iframe ref="previewFrame" :src="previewUrl" title="候选版本受控预览" sandbox="allow-scripts" referrerpolicy="no-referrer" class="preview-frame"></iframe></section>
          </template>
          <div v-else class="detail-empty"><h2>选择一个候选版本</h2></div>
        </section>
      </section>
      <section v-if="activeTab==='publish'&&canPublish" class="workspace">
        <aside class="queue-pane"><div class="pane-heading"><div><h2>可发布与历史版本</h2><span>{{filteredPublications.length}} 个匹配版本</span></div></div><div class="publication-filters"><Input v-model:value="filterAppId" placeholder="按应用 ID 筛选"/><Input v-model:value="filterChannel" placeholder="按通道筛选"/></div>
          <Table :columns="publicationColumns" :data-source="filteredPublications" :pagination="{pageSize:10,showSizeChanger:false}" row-key="releaseId" size="middle" :custom-row="(record:Publication)=>({onClick:()=>selectPublication(record)})">
            <template #bodyCell="{column,record}"><template v-if="column.key==='release'"><strong>{{record.appId}}</strong><div class="subline">v{{record.version}} · {{record.channel}}</div></template><Tag v-else-if="column.key==='status'" :color="record.status==='approved'?'processing':record.status==='superseded'?'warning':'success'">{{record.status==='superseded'?'历史版本':record.status==='approved'?'已批准':'当前发布'}} · {{record.suspended===true?'已暂停':record.suspended===false?'运行中':'状态未知'}}</Tag><Button v-else-if="column.key==='action'" size="small" @click.stop="selectPublication(record)">选择</Button></template>
            <template #emptyText><div class="empty">没有匹配的已批准、已发布或历史版本。</div></template>
          </Table>
        </aside>
        <section class="detail-pane">
          <template v-if="selectedPublication"><div class="detail-heading"><div><h2>{{selectedPublication.appId}} · {{selectedPublication.version}}</h2><p>{{selectedPublication.channel}} <span>·</span> {{selectedPublication.status==='superseded'?'历史版本':selectedPublication.status==='approved'?'已批准':'当前发布'}}</p><p>暂停状态：{{selectedPublication.suspended===true?'已暂停':selectedPublication.suspended===false?'运行中':'状态未知'}}</p></div><Tag :color="selectedPublication.status==='approved'?'processing':selectedPublication.status==='superseded'?'warning':'success'">{{selectedPublication.status==='superseded'?'历史版本':selectedPublication.status==='approved'?'已批准':'当前发布'}}</Tag></div><Descriptions bordered size="small" :column="2"><Descriptions.Item label="应用 ID">{{selectedPublication.appId}}</Descriptions.Item><Descriptions.Item label="版本">{{selectedPublication.version}}</Descriptions.Item><Descriptions.Item label="发布通道">{{selectedPublication.channel}}</Descriptions.Item><Descriptions.Item label="版本状态">{{selectedPublication.status}}</Descriptions.Item></Descriptions><section class="action-section"><h3>应用运行控制</h3><p class="hint">暂停后该应用所有通道和版本都不能运行。</p><div class="inline-action"><Input v-model:value="suspendReason" :placeholder="publicationSuspended?'恢复原因':'暂停原因'"/><Button v-if="canSuspend" danger :disabled="busy||!suspendReason.trim()" @click="changeSuspension(true)">暂停整个应用</Button><Button v-else-if="canResume" type="primary" :disabled="busy||!suspendReason.trim()" @click="changeSuspension(false)">恢复整个应用</Button><Button v-else disabled>状态未知，不能操作</Button></div></section><section class="action-section"><h3>发布</h3><p class="hint">仅对已批准的版本执行发布。</p><div class="inline-action"><Input v-model:value="publishReason" placeholder="发布备注（可选）"/><Button type="primary" :disabled="busy||selectedPublication.status!=='approved'" @click="publishSelected">发布此版本</Button></div></section><section class="action-section"><h3>回退到所选历史版本</h3><p class="hint">回退只切换当前通道的稳定版本，保留发布记录。</p><div class="inline-action"><Input v-model:value="rollbackReason" placeholder="回退原因（可选）"/><Button danger :disabled="busy||selectedPublication.status!=='superseded'" @click="rollbackSelected">回退至 {{selectedPublication.version}}</Button></div></section><section class="action-section"><h3>应用操作记录</h3><Table :data-source="publicationEvents" :pagination="{pageSize:8,showSizeChanger:false}" row-key="eventId" size="small"><Table.Column title="操作" data-index="action"/><Table.Column title="操作人" data-index="actorId"/><Table.Column title="时间" data-index="createdAt"/><Table.Column title="详情" key="detail"><template #default="{record}">{{JSON.stringify(record.detail)}}</template></Table.Column></Table></section></template>
          <div v-else class="detail-empty"><h2>选择一个版本</h2></div>
        </section>
      </section>
    </Spin>
  </main>
</template>

<style>
:root{font-family:Inter,"PingFang SC","Microsoft YaHei",sans-serif;color:#172b4d;background:#f5f7fa;font-synthesis:none;text-rendering:optimizeLegibility}*{box-sizing:border-box}body{margin:0;min-width:360px}.open-shell{max-width:1600px;margin:0 auto;padding:28px 32px}.topbar{display:flex;justify-content:space-between;align-items:center;margin-bottom:24px}.topbar h1,.detail-heading h2{margin:0;font-size:23px;font-weight:650;letter-spacing:-.02em}.topbar p,.detail-heading p{margin:5px 0 0;color:#64748b}.identity{display:flex;align-items:center;gap:14px;color:#52627a;font-size:13px}.workspace{display:grid;grid-template-columns:minmax(330px,390px) minmax(0,1fr);gap:20px;align-items:start}.queue-pane,.detail-pane{background:#fff;border:1px solid #e3e8ef;border-radius:10px;min-width:0}.queue-pane{overflow:hidden}.pane-heading{padding:18px 20px;border-bottom:1px solid #edf0f4}.pane-heading h2,.detail-pane h3{margin:0;font-size:16px;font-weight:600}.pane-heading span{display:block;margin-top:5px;color:#718096;font-size:12px}.queue-pane :deep(.ant-table){font-size:13px}.queue-pane :deep(.ant-table-tbody>tr){cursor:pointer}.subline{font-size:12px;color:#718096;margin-top:4px}.empty{padding:30px 12px;color:#718096}.detail-pane{padding:22px 24px}.detail-heading{display:flex;justify-content:space-between;align-items:center;gap:16px;margin-bottom:20px}.detail-heading p span{padding:0 4px}.detail-pane code{word-break:break-all;font-size:12px}.report-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:22px}.report-grid h3,.action-section h3{margin-bottom:12px}.report-grid pre{max-height:300px;overflow:auto;padding:14px;background:#f6f8fb;border:1px solid #e8edf3;border-radius:6px;font:12px/1.55 ui-monospace,SFMono-Regular,Consolas,monospace;white-space:pre-wrap;word-break:break-word}.action-section{padding-top:20px;margin-top:20px;border-top:1px solid #edf0f4}.hint{color:#64748b;font-size:13px}.checklist{display:grid;grid-template-columns:repeat(2,minmax(180px,1fr));gap:12px;margin:16px 0}.decision-row{display:grid;grid-template-columns:160px minmax(200px,1fr) auto;gap:12px;align-items:start}.inline-action{display:flex;gap:10px;align-items:center}.review-list article{padding:12px 0;border-bottom:1px solid #edf0f4}.review-list article>div{display:flex;align-items:center;gap:10px;color:#52627a;font-size:12px}.review-list time{margin-left:auto}.review-list p{margin:8px 0 0;white-space:pre-wrap}.detail-empty{min-height:360px;display:grid;align-content:center;justify-items:center;text-align:center;padding:30px}.detail-empty p{max-width:520px;color:#64748b;line-height:1.7}.notice{margin-bottom:16px}@media(max-width:1000px){.workspace{grid-template-columns:1fr}.report-grid{grid-template-columns:1fr}}@media(max-width:640px){.open-shell{padding:16px 12px}.topbar,.detail-heading{align-items:flex-start;flex-direction:column}.identity{width:100%;justify-content:space-between}.detail-pane{padding:18px 14px}.checklist{grid-template-columns:1fr}.decision-row{grid-template-columns:1fr}.inline-action{align-items:stretch;flex-direction:column}.report-grid pre{max-height:220px}}
 .preview-heading{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px}.preview-frame{display:block;width:100%;height:min(68vh,760px);min-height:440px;border:1px solid #dfe5ec;border-radius:6px;background:#fff}
 .automatic-results{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:14px 0}.automatic-results>div{padding:12px;background:#f6f8fb;border:1px solid #e8edf3;border-radius:6px}.automatic-results strong{font-size:13px}.automatic-results span{float:right;color:#52627a;font-size:12px}.automatic-results pre{max-height:120px;overflow:auto;margin:8px 0 0;font:12px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;white-space:pre-wrap;word-break:break-word}.check-row{display:flex;gap:9px;align-items:flex-start}.device-evidence{margin:16px 0}.device-evidence h4{margin:0 0 10px}.device-row{display:grid;grid-template-columns:minmax(100px,150px) minmax(160px,1fr) auto;gap:10px;align-items:center;padding:10px 0;border-bottom:1px solid #edf0f4}.device-row strong{overflow-wrap:anywhere}
 .tabbar{display:flex;gap:8px;margin-bottom:16px}.publication-filters{display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:14px 16px;border-bottom:1px solid #edf0f4}
@media(max-width:640px){.publication-filters{grid-template-columns:1fr}.device-row{grid-template-columns:1fr}}
</style>
