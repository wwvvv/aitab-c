<script setup lang="ts">
import {onMounted,ref} from 'vue';
import {Page} from '@vben/common-ui';
import {Alert,Descriptions} from 'ant-design-vue';
import {useVbenVxeGrid} from '../adapter/vxe-table';
import 'vxe-pc-ui/lib/style.css';
import 'vxe-table/lib/style.css';
import {api} from '../session';
const error=ref('');const counts=ref<{pending:number;published:number}|null>(null);
const [Grid,grid]=useVbenVxeGrid({gridOptions:{pagerConfig:{enabled:false},columns:[{field:'time',title:'时间',formatter:({cellValue})=>new Date(cellValue).toLocaleString()},{field:'action',title:'操作'},{field:'target',title:'对象'},{field:'result',title:'结果'}],data:[],emptyText:'暂无操作记录'}});
onMounted(async()=>{try{const result=await api<{pending:number;published:number;events:any[]}>('/overview');counts.value=result;grid.setGridOptions({data:result.events});}catch(e){error.value=(e as Error).message;}});
</script><template><Page title="首页"><Alert v-if="error" type="error" :message="error"/><Descriptions v-if="counts" bordered><Descriptions.Item label="待审核版本">{{counts.pending}}</Descriptions.Item><Descriptions.Item label="已上架应用">{{counts.published}}</Descriptions.Item></Descriptions><h2 class="my-4">我的最近操作</h2><Grid/></Page></template>
