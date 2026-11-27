import {createHash} from 'node:crypto';
export const groupsModulePath='/chunks/HomeNavGroup-CBVR3ude.js';
export function adaptItabGroupsModule(bytes){
 if(createHash('sha256').update(bytes).digest('hex')!=='fa0fd73de7b25b3755c0bc72318e9c912b5b6711904bd0000327168b1a591001')throw Error('ITAB_GROUPS_MODULE_CHANGED');
 let source=bytes.toString();
 // Original add/edit/delete only mutates the local store; unlike drag reorder,
 // these operations never call SAVE_CONFIG. Keep the native UI and persistence
 // transport, but explicitly save the changed navigation after Vue's store tick.
 const save='queueMicrotask(()=>import("./save_config-C9LmUyD5.js").then(api=>api.SAVE_CONFIG("navConfig",true)).catch(()=>alert("分组保存失败，请手动保存后重试")))';
 for(const [before,after] of [
  ['Ze.name="常用",delete Ze.id}function ra','Ze.name="常用",delete Ze.id;'+save+'}function ra'],
  ['.then(()=>{Fe.value.splice(ta,1),a.id===H.value',
   '.then(()=>{const index=Fe.value.findIndex(group=>group.id===a.id);if(index<0||Fe.value[index]!==a)return;if(DDLI_containsProtected(a))return void o("该分组包含不可删除的桌面应用");if(Fe.value.length<2)return void o("至少预留一个分组");Fe.value.splice(index,1),a.id===H.value'],
  ['a.id===H.value&&R(Fe.value[0].id)})','a.id===H.value&&R(Fe.value[0].id);'+save+'}).catch(error=>{if(error!=="cancel"&&error!=="close")alert("分组删除未完成，请刷新核对后重试")})'],
 ]){if(source.split(before).length!==2)throw Error('ITAB_GROUPS_SEAM_CHANGED');source=source.replace(before,after);}
 return Buffer.from('import {containsProtectedDesktopEntry as DDLI_containsProtected} from "/ddli.cn/desktop-entries.mjs";\n'+source);
}
export const dragInputModulePath='/chunks/draggable-BjjyhifY.js';
export function adaptItabDragInput(bytes){
 if(createHash('sha256').update(bytes).digest('hex')!=='59e5530c9d613fcb6ce08c92fef5b355bcb97176292f2cc7b735d419ec4a51c8')throw Error('ITAB_DRAG_INPUT_CHANGED');
 const source=bytes.toString(),before='this.instance.draggable({inertia:!1';
 if(source.split(before).length!==2)throw Error('ITAB_DRAG_INPUT_SEAM_CHANGED');
 // Interact's checker runs before its native hold timer is prepared. Choose
 // the delay per input, not the viewport that happened to exist at mount.
 const after='this.instance.actionChecker(DDLI_dragAction),'+before;
 return Buffer.from('import {nativeDragAction as DDLI_dragAction} from "/ddli.cn/desktop-navigation.mjs";\n'+source.replace(before,after));
}
export function adaptItabDesktopPaging(bytes){
 let source=bytes.toString();
 for(const [before,after]of [
  ['[c.value?(V(!0),j(ae','[(c.value||DDLI_compact.value&&Math.abs(i.value.findIndex(t=>String(t.id)===String(a.id))-i.value.findIndex(t=>String(t.id)===String(_.value)))<=1)?(V(!0),j(ae'],
  ['["touchDisabled","index","id","isDrag","isBatchEditIcon","activeId","data","onUpdate:data"])],8,Qt)','["touchDisabled","index","id","isDrag","isBatchEditIcon","activeId","data","onUpdate:data"]),C(DDLI_PageStops,{groupId:e.id},null,8,["groupId"])],8,Qt)'],
  ['C(Zt,{style:{flex:"1"}})','C(Zt,{style:{flex:"1"}}),C(DDLI_Pagination)']
 ]){if(source.split(before).length!==2)throw Error('ITAB_PAGING_SEAM_CHANGED');source=source.replace(before,after);}
 return Buffer.from('import DDLI_Pagination,{compactDesktop as DDLI_compact,PageStops as DDLI_PageStops} from "/ddli.cn/desktop-pagination.mjs";\n'+source);
}
export const gridWheelModulePath='/chunks/gridScrollEvent-DHWwR4cH.js';
export function adaptItabGridWheel(bytes){
 if(createHash('sha256').update(bytes).digest('hex')!=='908f08257858a18851e3fb3481de5e00f048ccf5ecc76438d53956844039386c')throw Error('ITAB_GRID_WHEEL_CHANGED');
 const source=bytes.toString(),before='function(e){var t;if("simple"==u.value.layout.view)return;';
 if(source.split(before).length!==2)throw Error('ITAB_GRID_WHEEL_SEAM_CHANGED');
 return Buffer.from(source.replace(before,'function(e){var t;if(window.matchMedia("(max-width: 900px)").matches||"simple"==u.value.layout.view)return;'));
}
