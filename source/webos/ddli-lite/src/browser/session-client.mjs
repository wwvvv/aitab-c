// Browser client for the existing DDLI service; no vendor token or disk storage.
import {createApiClient} from './api-client.mjs';

const componentMethods = new Map([
  ...['status','subscriptions','orders','pdf/getCovertStatus'].map(p=>['/'+p,'GET']),
  ...['uploadFile','downloadFile','records/getPage',...['pdfConversion','pdfConversionImage','imageToPdfConversion','wordConversion','excelConversion','pptConversion','mergeMorePdf','splitPdf','pdfEncrypt','pdfDecrypt','ocrImage'].map(p=>'pdf/'+p)].map(p=>['/'+p,'POST']),
  ['/records/delete','DELETE'],
]);
export function createSessionClient({fetchImpl = globalThis.fetch, onInvalidated = () => {}} = {}) {
  let session = null, generation = 0, resetting = false, historyBusy = false, historyUncertain = false, dataRequests = 0;
  const api = createApiClient({fetchImpl});
  const revisions = new Map();
  function invalidate() { historyUncertain = false; session = null; revisions.clear(); generation++; onInvalidated(); }
  async function request(path, method = 'GET', body, csrf = true) {
    const requestGeneration = generation;
    const headers = { Accept:'application/json', 'X-Dtab-Client':'newtab-v1' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if ((method !== 'GET' && csrf) || path.split('?')[0] === '/dtab/sync') {
      if (!session?.csrfToken) throw Object.assign(Error('请先登录'), {status:401});
      headers['X-Dtab-CSRF'] = session.csrfToken;
    }
    const dataRequest=/^\/dtab\/(desktop(?:\/reset)?|apps|notes\/(sync|push)|sync)$/.test(path.split('?')[0]);
    if(dataRequest)dataRequests++;
    try {
    const {response, payload} = await api.request(path, {
      method, headers,
      ...(body === undefined ? {} : {body:JSON.stringify(body)}),
      afterFetch() { if (requestGeneration !== generation) throw Error('Session changed during request'); },
      afterParse() { if (requestGeneration !== generation) throw Error('Session changed during response'); },
    });
    if (!response.ok || payload.code !== 200) {
      if (response.status === 401) invalidate();
      throw Object.assign(Error(payload.msg || '请求失败'), {status:response.status, data:payload.data});
    }
    return payload.data;
    } finally { if(dataRequest)dataRequests--; }
  }
  function kindCheck(kind) { if (!['desktop','apps'].includes(kind)) throw Error('Unknown document kind'); }
  function acceptSession(value) {
    if (!value?.authenticated || !value.user?.userId || typeof value.csrfToken !== 'string') throw Error('Invalid session response');
    if (session?.user.userId !== value.user.userId) { revisions.clear(); generation++; }
    session = value;
    return structuredClone(value.user);
  }
  return {
    async register(username,password){return request('/dtab/auth/register','POST',{username,password},false);},
    async login(username, password) {
      invalidate();
      const epoch = generation;
      const value = await request('/dtab/auth/login','POST',{username,password},false);
      if (epoch !== generation) throw Error('Session changed during login');
      return acceptSession(value);
    },
    async refresh() {
      const epoch = generation;
      try { const value = await request('/dtab/auth/session'); if (epoch !== generation) throw Error('Session changed'); return acceptSession(value); }
      catch(error) { if (error.status === 401) return null; throw error; }
    },
    async logout() {
      try { await request('/dtab/auth/logout','POST',{},Boolean(session)); }
      finally { invalidate(); }
    },
    async deleteAccount(currentPassword) {
      try { await request('/dtab/auth/delete-account','POST',{currentPassword}); }
      catch(error) {
        const code={400:'DDLI_DELETE_PASSWORD',403:'DDLI_DELETE_FORBIDDEN',409:'DDLI_DELETE_FILES'}[error?.status];
        if(code)throw Object.assign(error,{code});
        throw error;
      }
      invalidate();
    },
    async sync(operation,input) {
      if(historyBusy||historyUncertain||resetting)throw Error('数据操作尚未完成');
      let value;
      if(operation==='read'){
        const query=Number.isSafeInteger(input?.timestamp)&&input.timestamp>=0&&input?.dataHash?'?'+new URLSearchParams({knownTimestamp:String(input.timestamp),knownDataHash:input.dataHash}):'';
        value=await request('/dtab/sync'+query);
      }else if(operation==='push')value=await request('/dtab/sync','POST',input);
      else throw Error('Unknown sync operation');
      if(!value||!Number.isSafeInteger(value.timestamp)||value.timestamp<0||typeof value.dataHash!=='string'||!value.expected)throw Error('同步响应缺少有效版本');
      revisions.set('desktop',value.expected.desktopRevision);
      revisions.set('apps',value.expected.appsRevision);
      return structuredClone(value);
    },
    async read(kind) {
      kindCheck(kind);
      if (historyBusy || historyUncertain) throw Error('History restore requires refresh');
      if (kind === 'desktop' && resetting) throw Error('Desktop reset in progress');
      const epoch = generation;
      const value = await request('/dtab/' + kind);
      if (epoch !== generation) throw Error('Session changed during read');
      if (!Number.isSafeInteger(value.revision) || value.revision < 0 || !value[kind]) throw Error('Invalid document response');
      revisions.set(kind,value.revision);
      return structuredClone(value);
    },
    async write(kind, document) {
      kindCheck(kind);
      if (historyBusy || historyUncertain) throw Error('History restore requires refresh');
      if (kind === 'desktop' && resetting) throw Error('Desktop reset in progress');
      if (!revisions.has(kind)) throw Error('Read document before writing');
      const epoch = generation;
      const value = await request('/dtab/' + kind,'PUT',{expectedRevision:revisions.get(kind),[kind]:document});
      if (epoch !== generation) throw Error('Session changed during write');
      if (!Number.isSafeInteger(value.revision) || value.revision < 1) throw Error('Invalid revision response');
      revisions.set(kind,value.revision);
      return value.revision;
    },
    async resetDesktop(selection, expectedRevision) {
      if (historyBusy || historyUncertain) throw Error('History restore requires refresh');
      if (resetting) throw Error('Desktop reset in progress');
      if (!session || !revisions.has('desktop')) throw Error('Read document before resetting');
      if (!selection || Object.keys(selection).sort().join(',') !== 'kind,templateContentHash,templateVersion' ||
          !['icon','base'].includes(selection.kind) || !/^[1-9]\d{0,17}$/.test(selection.templateVersion) ||
          typeof selection.templateVersion !== 'string' || typeof selection.templateContentHash !== 'string' || !/^[a-f0-9]{64}$/.test(selection.templateContentHash)) throw Error('Invalid reset selection');
      if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || expectedRevision === Number.MAX_SAFE_INTEGER ||
          revisions.get('desktop') !== expectedRevision) throw Error('Desktop changed since preview');
      const epoch = generation, intent = {...selection, expectedRevision, requestId:crypto.randomUUID()};
      const confirmed = value => value?.revision === expectedRevision + 1 &&
        Array.isArray(value.desktop?.navConfig) && value.desktop?.baseConfig &&
        Object.entries(intent).every(([key,item])=>value.desktop.lastDesktopReset?.[key] === item);
      resetting = true;
      try {
        let value;
        try {
          value = await request('/dtab/desktop/reset','POST',intent);
          if (!confirmed(value)) throw Error('Reset response not confirmed');
        } catch(error) {
          if (epoch !== generation || [400,401,403,404,409,413,415].includes(error.status)) throw error;
          // A lost response may hide a committed reset. Never send a second POST.
          value = await request('/dtab/desktop');
          if (!confirmed(value)) throw Error('Reset state uncertain; reload before retrying');
        }
        if (epoch !== generation) throw Error('Session changed during reset');
        revisions.set('desktop',value.revision);
        return structuredClone(value);
      } catch(error) {
        // Do not allow a later save using a revision whose reset outcome is unknown.
        if (epoch === generation) revisions.delete('desktop');
        throw error;
      } finally { resetting = false; }
    },
    async history(action,input={}) {
      if(!['list','create','preview','restore','receipt'].includes(action))throw Error('Unknown history operation');
      if(!session)throw Object.assign(Error('请先登录'),{status:401});
      if(historyBusy || historyUncertain || resetting || dataRequests)throw Error('History operation requires refresh');
      const mutation=['create','restore'].includes(action),epoch=generation;
      const intent=structuredClone(input);
      if(mutation && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(intent.requestId||''))throw Error('History request ID required');
      const confirmed=value=>value && value.requestId===intent.requestId && typeof value.snapshotId==='string' &&
        (action!=='restore'||value.snapshotId===intent.snapshotId && typeof value.backupSnapshotId==='string');
      if(mutation)historyBusy=true;
      if(action==='restore')revisions.clear();
      try{
        let value;
        try{
          value=await request('/dtab/history/'+action,'POST',intent);
          if(mutation&&!confirmed(value))throw Error('Invalid history result');
        }catch(error){
          if(!mutation || epoch!==generation || [400,401,403,404,409,413,415].includes(error.status))throw error;
          // Never resend a mutation after an ambiguous response.
          try {
            const receipt=await request('/dtab/history/receipt','POST',{requestId:intent.requestId});
            if(!receipt?.found || receipt.action!==action || !confirmed(receipt.result))throw Error('Unconfirmed receipt');
            value=receipt.result;
          } catch (receiptError) {
            if(epoch!==generation)throw receiptError;
            // A receipt endpoint failure says nothing about the original commit.
            throw Error('History result uncertain; reload before retrying');
          }
        }
        if(epoch!==generation)throw Error('Session changed during history operation');
        return structuredClone(value);
      }catch(error){
        if(mutation&&epoch===generation&&![400,401,403,404,409,413,415].includes(error.status))historyUncertain=true;
        throw error;
      }finally{
        if(mutation)historyBusy=false;
        if(action==='restore'&&epoch===generation)revisions.clear();
      }
    },
    async notes(operation,input) {
      if(historyBusy || historyUncertain)throw Error('History restore requires refresh');
      if(!['sync','push'].includes(operation))throw Error('Unknown notes operation');
      const epoch=generation;
      const updates=new Map(),deletes=new Map();let query=input,pages=0;
      for(;;){
        const value=await request('/dtab/notes/'+operation,'POST',query);
        if(epoch!==generation)throw Error('Session changed during notes sync');
        if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid notes response');
        if(operation==='push'){
          if(!Array.isArray(value.results))throw Error('Invalid notes response');
          return structuredClone(value);
        }
        if(input?.probe===true){if(typeof value.empty!=='boolean')throw Error('Invalid notes response');return structuredClone(value);}
        if(!Number.isSafeInteger(value.serverTime)||value.serverTime<1||value.serverTime<query.since||
          !Array.isArray(value.updates)||!Array.isArray(value.deletes)||
          value.hasMore!==undefined&&typeof value.hasMore!=='boolean')throw Error('Invalid notes response');
        for(const note of value.updates){updates.set(note.id,note);deletes.delete(note.id);}
        for(const note of value.deletes){deletes.set(note.id,note);updates.delete(note.id);}
        if(!value.hasMore)return structuredClone({updates:[...updates.values()],deletes:[...deletes.values()],serverTime:value.serverTime});
        if(value.serverTime<=query.since||++pages>=10000)throw Error('Notes sync pagination did not finish');
        query={since:value.serverTime};
      }
    },

    async component(path,{method='GET',body,params}={}) {
      if(componentMethods.get(path)!==method)throw Error('Unknown component operation');
      if(!session)throw Object.assign(Error('请先登录'),{status:401});
      const epoch=generation,headers={Accept:'application/json','X-Dtab-Client':'newtab-v1'};
      const query=new URLSearchParams();
      for(const [key,value] of Object.entries(params||{})) {
        if(!['string','number','boolean'].includes(typeof value))throw Error('Invalid component query');
        query.set(key,String(value));
      }
      if(method==='GET'&&body!==undefined)throw Error('GET body not allowed');
      if(method!=='GET')headers['X-Dtab-CSRF']=session.csrfToken;
      const multipart=body instanceof FormData;
      if(body!==undefined&&!multipart)headers['Content-Type']='application/json';
      const {response,payload}=await api.request('/dtab/components'+path+(query.size?'?'+query:''),{
        method,headers,
        ...(body===undefined?{}:{body:multipart?body:JSON.stringify(body)}),
        afterFetch(){if(epoch!==generation)throw Error('Session changed during component request');},
        afterParse(){if(epoch!==generation)throw Error('Session changed during component response');},
      });
      if(!response.ok||payload.code!==200) {
        if(response.status===401)invalidate();
        throw Object.assign(Error(payload.msg||'工具请求失败'),{status:response.status,data:payload.data});
      }
      return payload;
    },
    get user() { return session ? structuredClone(session.user) : null; },
  };
}

