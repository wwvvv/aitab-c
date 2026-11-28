import {b as useNavConfig, h as activeGroupId, a3 as appWindows} from '/chunks/stocksCache-Bg9B71aN.js';
import addToDesk from '/chunks/addToDesk-BUsXhdV8.js';
import {al as elementPlus} from '/chunks/vendor-element-plus-n6HoeMX0.js';
import {findAppCenterWidget} from '/ddli.cn/app-center-contract.mjs';
import {appCenterCatalogState,loadAppCenterCatalog} from '/ddli.cn/app-center-catalog-store.mjs';
import {isAvailableWidget} from '/ddli.cn/app-center-listing.mjs';
import {n as normalizeCountdown} from '/chunks/staleAssetReload.lazy-DfOSkU9D.js';

export {useNavConfig};

function canAdd(navConfig) {
  if (!Array.isArray(navConfig) || navConfig.length === 0) {
    elementPlus.ElMessage.warning('请先创建桌面分组');
    return false;
  }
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

export function activatePublicZip(app){
  if(app?.source!=='public'||app.visibility!=='public'||app.status!=='published'||!/^[a-z][a-z0-9.-]{2,95}$/.test(app.key))return false;
  const component='zip-'+app.key,nav=useNavConfig().value;
  const saved=findAppCenterWidget(nav,component,activeGroupId.value);
  if(saved?.zipAppId===app.key){appWindows.setDialogApp(saved);return true;}
  if(!canAdd(nav))return false;
  addToDesk({name:app.name,component,zipAppId:app.key,type:'component',insetType:'iframe',size:'1x1',config:{appId:app.key,name:app.name,src:app.icon},src:/^\/(?!\/)/.test(app.icon||'')?app.icon:''});
  return true;
}

export function openAppCenterWidget(row) {
  const saved = findAppCenterWidget(useNavConfig().value, row?.component, activeGroupId.value);
  const trusted = appCenterCatalogState.widgets.find(widget=>widget.component===row?.component);
  if (!saved) {
    elementPlus.ElMessage.warning('桌面上已没有此应用，请重新添加');
    return false;
  }
  if (!trusted || !isAvailableWidget(row) || !isAvailableWidget(trusted) || !isAvailableWidget(saved)) {
    elementPlus.ElMessage.warning('应用失效');
    return false;
  }
  appWindows.setDialogApp(saved);
  return true;
}

export async function addAppCenterWidget(row, size) {
  if(!appCenterCatalogState.loaded) {
    try { await loadAppCenterCatalog(); }
    catch { elementPlus.ElMessage.warning('应用目录暂不可用'); return false; }
  }
  const trusted=appCenterCatalogState.widgets.find(widget=>widget._id===row?._id&&widget.component===row?.component);
  if(!trusted||!isAvailableWidget(trusted)||!/^[a-f0-9]{24}$/.test(trusted._id)||!['1x1','1x2','2x1','2x2','2x4'].includes(size))return false;
  const navConfig=useNavConfig().value;
  if(!canAdd(navConfig))return false;
  const item=JSON.parse(JSON.stringify(trusted.component==='countdown'?{...trusted,config:normalizeCountdown(trusted.config)}:trusted));
  delete item._id;delete item.description;delete item.downloadCount;
  item.size=size;
  addToDesk(item);
  return true;
}
