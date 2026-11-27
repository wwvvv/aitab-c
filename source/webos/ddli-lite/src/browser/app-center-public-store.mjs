// Anonymous App Center catalogue. This is the platform API path only: it never
// reads the legacy catalogue document and it never writes results to a cache.
// Installed desktop widgets and their launch data stay in app-center-catalog-store.
import {a1 as reactive} from '/chunks/vendor-vue-Nq1w0RH7.js';
import {getPublicApi} from './api-client.mjs';

const DEFAULT_PAGE_SIZE=24;
const MAX_PAGE_SIZE=60;

export const appCenterPublicState=reactive({
  items:[],total:0,page:1,pageSize:DEFAULT_PAGE_SIZE,loading:false,error:''
});

let sequence=0;

function publicCatalogPath({query='',kind='',tag='',page=1,pageSize=DEFAULT_PAGE_SIZE}){
  const params=new URLSearchParams();
  if(query)params.set('q',query);
  if(kind)params.set('kind',kind);
  if(tag)params.set('tag',tag);
  params.set('page',String(page));
  params.set('pageSize',String(pageSize));
  return '/catalog/apps?'+params.toString();
}

// Each call is a real request: there is no completed-response cache to fall
// back to. `append` is only for the next page of one browse session.
export async function loadAppCenterPublicCatalog({query='',kind='',tag='',page=1,pageSize=DEFAULT_PAGE_SIZE,append=false}={}){
  const current=++sequence;
  const size=Math.min(Math.max(Number(pageSize)||DEFAULT_PAGE_SIZE,1),MAX_PAGE_SIZE);
  const requestedPage=Math.max(Number(page)||1,1);
  appCenterPublicState.loading=true;
  appCenterPublicState.error='';
  try{
    const data=await getPublicApi(publicCatalogPath({query,kind,tag,page:requestedPage,pageSize:size}));
    if(!data||!Array.isArray(data.items))throw new Error('CATALOG_RESPONSE_INVALID');
    if(current!==sequence)return data;
    appCenterPublicState.items=append?[...appCenterPublicState.items,...data.items]:data.items;
    appCenterPublicState.total=Number(data.total)||0;
    appCenterPublicState.page=Number(data.page)||requestedPage;
    appCenterPublicState.pageSize=Number(data.pageSize)||size;
    return data;
  }catch(error){
    if(current===sequence){
      appCenterPublicState.error='应用目录暂不可用';
      if(!append){appCenterPublicState.items=[];appCenterPublicState.total=0;}
    }
    throw error;
  }finally{
    if(current===sequence)appCenterPublicState.loading=false;
  }
}
