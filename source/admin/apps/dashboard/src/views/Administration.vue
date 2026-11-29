<script setup lang="ts">
import {computed,ref} from 'vue';
import {useRoute} from 'vue-router';
import {Page} from '@vben/common-ui';
import {Alert,Modal,message} from 'ant-design-vue';
import {useVbenForm} from '../adapter/form';
import {api,session} from '../session';
const route=useRoute();const roles=computed(()=>route.path==='/roles');const error=ref('');
const receipt=ref('');
const [RoleForm]=useVbenForm({schema:[{fieldName:'memberId',label:'成员 ID',component:'Input',rules:'required'},{fieldName:'role',label:'角色',component:'Select',rules:'required',componentProps:{options:(session.value?.roles??[]).map(value=>({value,label:value}))}},{fieldName:'operation',label:'操作',component:'Select',rules:'required',componentProps:{options:[{value:'POST',label:'授予角色'},{value:'DELETE',label:'撤销角色'}]}}],handleSubmit:values=>confirmChange(values,true)});
const creatorActions=[{value:'ban',label:'封禁创作者'},{value:'unban',label:'解除封禁（仅限最近一次操作为封禁）'},{value:'revoke',label:'撤销创作者资格'}];
const [CreatorForm]=useVbenForm({schema:[{fieldName:'memberId',label:'创作者成员 ID',component:'Input',rules:'required'},{fieldName:'reason',label:'原因',component:'Textarea',rules:'required'},{fieldName:'operation',label:'操作',component:'Select',rules:'required',componentProps:{options:creatorActions}}],handleSubmit:values=>confirmChange(values,false)});
function confirmChange(values:Record<string,any>,role:boolean){
 const {operation,...body}=values;const label=role?(operation==='POST'?'授予角色':'撤销角色'):creatorActions.find(a=>a.value===operation)?.label;
 Modal.confirm({title:label,content:body.memberId+(role?' · '+body.role:' · '+body.reason),async onOk(){error.value='';receipt.value='';try{const result=await api<{roles?:string[];restricted?:boolean}>(role?'/roles':'/creators/'+operation,role?operation:'POST',body);receipt.value=role?`${body.memberId} · 当前角色：${result.roles?.join('、')||'无'}`:`${body.memberId} · ${result.restricted?'已受限':'已解除封禁'}`;message.success('操作已完成');}catch(e){error.value=(e as Error).message;}}});
}
</script><template><Page :title="roles?'角色管理':'创作者封禁'"><Alert v-if="error" type="error" :message="error"/><Alert v-if="receipt" type="success" :message="receipt"/><RoleForm v-if="roles"/><CreatorForm v-else/></Page></template>
