import {a1 as reactive} from '/chunks/vendor-vue-Nq1w0RH7.js';

export const appCenterCatalogState=reactive({catalog:[],widgets:[],loading:false,error:'',loaded:false});
let pending=null;

// Concurrent consumers share one request; explicit refreshes start a new request
// whenever there is no request already in flight.
export function loadAppCenterCatalog({refresh=false}={}) {
  if(pending)return pending;
  if(appCenterCatalogState.loaded&&!refresh)return Promise.resolve(appCenterCatalogState);
  appCenterCatalogState.loading=true;
  appCenterCatalogState.error='';
  pending=(async()=>{
    try {
      const response=await fetch('/ddli.cn/app-center-native-catalog.json',{credentials:'same-origin',cache:'no-store'});
      const body=await response.json();
      if(!response.ok||!Array.isArray(body.widgets))throw new Error('应用目录读取失败');
      appCenterCatalogState.catalog=[];
      appCenterCatalogState.widgets=body.widgets;
      appCenterCatalogState.loaded=true;
      return appCenterCatalogState;
    } catch(error) {
      appCenterCatalogState.error='应用目录暂不可用';
      throw error;
    } finally {
      appCenterCatalogState.loading=false;
      pending=null;
    }
  })();
  return pending;
}
