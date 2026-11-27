import {b as useNavConfig, h as activeGroupId, a3 as appWindows} from '/chunks/stocksCache-Bg9B71aN.js';
import addToDesk from '/chunks/addToDesk-BUsXhdV8.js';
import {al as elementPlus} from '/chunks/vendor-element-plus-n6HoeMX0.js';
import {collectAppCenterIds, createAppCenterDesktopItem, findAppCenterWidget} from '/ddli.cn/app-center-contract.mjs';
import {reportAppCenterAdd} from '/ddli.cn/app-center-service.mjs';
import {loadAppCenterCatalog} from '/ddli.cn/app-center-catalog-store.mjs';
import {isAvailableWidget} from '/ddli.cn/app-center-listing.mjs';
import {n as normalizeCountdown} from '/chunks/staleAssetReload.lazy-DfOSkU9D.js';

function report(key) {
  reportAppCenterAdd(key).then(detail=>window.dispatchEvent(new CustomEvent('ddli-app-center-stats',{detail})))
    .catch(()=>elementPlus.ElMessage.warning('已添加到桌面，但应用中心未能保存添加记录'));
}

export {useNavConfig};

function canAdd(navConfig) {
  if (!Array.isArray(navConfig) || navConfig.length === 0) {
    elementPlus.ElMessage.warning('请先创建桌面分组');
    return false;
  }
  // Match addToDesk's own current-group selection, including its fallback.
  const group = navConfig.find(group => group?.id == activeGroupId.value) || navConfig[0];
  if (!Array.isArray(group?.children)) {
    elementPlus.ElMessage.warning('当前桌面分组不可用');
    return false;
  }
  if (group.children.length >= 300) {
    elementPlus.ElMessage.warning('当前分组已满，请切换分组后添加');
    return false;
  }
  return true;
}

export async function addAppCenterApp(appId) {
  let catalog;
  try {({catalog}=await loadAppCenterCatalog({refresh:true}));}
  catch{elementPlus.ElMessage.warning('应用目录暂不可用');return false;}
  const navConfig=useNavConfig().value;
  if(collectAppCenterIds(navConfig).has(appId))return false;
  let item;
  try {item=createAppCenterDesktopItem(appId,catalog);}
  catch {elementPlus.ElMessage.warning('此应用暂不可用');return false;}
  if(!canAdd(navConfig))return false;
  addToDesk(item);
  report(appId);
  return true;
}

export function openAppCenterWidget(row) {
  const saved = findAppCenterWidget(useNavConfig().value, row?.component, activeGroupId.value);
  if (!saved) {
    elementPlus.ElMessage.warning('桌面上已没有此应用，请重新添加');
    return false;
  }
  if (!isAvailableWidget(row) || !isAvailableWidget(saved)) {
    elementPlus.ElMessage.warning('应用失效');
    return false;
  }
  appWindows.setDialogApp(saved);
  return true;
}

export function addAppCenterWidget(row, size) {
  if(!isAvailableWidget(row)||!/^[a-f0-9]{24}$/.test(row._id)||!['1x1','1x2','2x1','2x2','2x4'].includes(size))return false;
  if(!canAdd(useNavConfig().value))return false;
  const item=JSON.parse(JSON.stringify(row.component==='countdown'?{...row,config:normalizeCountdown(row.config)}:row));
  delete item._id;delete item.description;delete item.downloadCount;
  item.size=size;
  addToDesk(item);
  report('widget-'+row._id);
  return true;
}
