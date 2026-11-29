<script setup lang="ts">
import {watch} from 'vue';
import {Button} from 'ant-design-vue';
import {StatusTag} from '@aitab/ui';
import {useVbenVxeGrid} from '../adapter/vxe-table';
import 'vxe-pc-ui/lib/style.css';
import 'vxe-table/lib/style.css';
const props=defineProps<{rows:any[]}>();const emit=defineEmits<{select:[row:any]}>();
const [Grid,grid]=useVbenVxeGrid({gridOptions:{pagerConfig:{enabled:false},data:[],columns:[{field:'appId',title:'应用 ID',minWidth:140},{field:'version',title:'版本',width:76},{field:'status',title:'状态',slots:{default:'status'}},{title:'操作',width:70,slots:{default:'action'}}],emptyText:'暂无版本'}});
watch(()=>props.rows,rows=>grid.setGridOptions({data:rows}),{immediate:true});
</script><template><Grid><template #status="{row}"><StatusTag :status="row.status"/></template><template #action="{row}"><Button size="small" @click="emit('select',row)">查看</Button></template></Grid></template>
