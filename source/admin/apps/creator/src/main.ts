import { createApp, h, onMounted, onUnmounted, ref, type Component } from 'vue';
import { Alert, Button, Checkbox, ConfigProvider, Input, Modal, Progress, Select, Spin, Tag, Upload } from 'ant-design-vue';
import { createIdentityApi } from '../../../../webos/ddli-lite/src/browser/identity-api.mjs';
import { zipStorage } from '../../../../webos/ddli-lite/src/browser/zip-storage.mjs';
import { MAX_PACKAGE_BYTES, PACKAGE_SIZE_LABEL } from '../../../../workers/src/packages/size.mjs';
import { createApiClient } from '../../../../webos/ddli-lite/src/browser/api-client.mjs';
import QRCode from 'qrcode';
import 'ant-design-vue/dist/reset.css';
import './style.css';

type Agreement = { content: string; version: string; sha256: string; signingOpen: boolean; signed: boolean; signedAt?: string | null };
type Manifest = { appId?: string; name?: string; version?: string; entry?: string; kind?: string; devices?: Record<string, string> };
type Diagnostic = { code?: string; path?: string; message?: string };
type PackageReport = { errors?: Diagnostic[]; warnings?: Diagnostic[] };
type PageRoute = { page: 'preview'; ticketId: string } | { page: 'release'; appId: string; releaseId: string } | { page: 'upload' | 'status'; appId: string } | { page: 'agreement' | 'home' };
type AppItem = { appId: string; name: string; kind: string; iconUrl?: string; coverUrl?: string; version?: string | null; status?: string; summary?: string; description?: string; tags?: string[]; visibility?: string };
type Release = { releaseId: string; appId: string; version: string; status: string; packageBytes: number | null; manifest: Manifest | null; report: PackageReport | null; nicknameAuth: boolean };
type PlatformCall = (path: string, options?: { method?: string; input?: unknown; csrfToken?: string; credentials?: string }) => Promise<unknown>;

const { platform: rawPlatform } = createApiClient();
const platform = rawPlatform as unknown as PlatformCall;
const label: Record<string, string> = {
  candidate: '候选', submitted: '审核中', in_review: '审核中', changes_requested: '需修改',
  failed: '未通过', approved: '已通过', publishing: '已通过', published: '已上架',
  superseded: '旧版本', suspended: '已暂停',
};
const message = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;
function link(href: string, text: string) { return h('a', { href }, text); }
function button(text: string, fn: () => void | Promise<void>, disabled = false) {
  return h(Button, { type: 'primary', onClick: fn, disabled }, () => text);
}
const UiSelect = Select as unknown as Component;
function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function inputValue(value: unknown): string {
  const target = record(record(value).target);
  return typeof target.value === 'string' ? target.value : '';
}
function validPreviewEntry(value: string, sessionId: string): boolean {
  try {
    const url = new URL(value);
    const localHost = (host: string) => ['localhost', '127.0.0.1'].includes(host);
    const localRuntime = url.protocol === 'http:' && location.protocol === 'http:' &&
      localHost(url.hostname) && localHost(location.hostname);
    const allowedOrigin = url.origin === 'https://app.aitab.de' || localRuntime;
    return allowedOrigin && url.origin !== location.origin &&
      url.pathname === `/preview/${sessionId}/` && !url.search && !url.hash &&
      value === `${url.origin}/preview/${sessionId}/`;
  } catch {
    return false;
  }
}
function toRelease(value: unknown): Release {
  const item = record(value);
  if (typeof item.releaseId !== 'string' || typeof item.appId !== 'string' ||
      typeof item.version !== 'string' || typeof item.status !== 'string') {
    throw Error('服务器返回的候选版本信息不完整');
  }
  return {
    releaseId: item.releaseId,
    appId: item.appId,
    version: item.version,
    status: item.status,
    packageBytes: typeof item.packageBytes === 'number' ? item.packageBytes : null,
    manifest: item.manifest && typeof item.manifest === 'object' ? record(item.manifest) as Manifest : null,
    report: item.report && typeof item.report === 'object' ? record(item.report) as PackageReport : null,
    nicknameAuth: item.nicknameAuth === true,
  };
}
function diagnosticList(value: unknown): Diagnostic[] {
  if (!Array.isArray(value)) return [];
  return value.map(entry => {
    const item = record(entry);
    return {
      ...(typeof item.code === 'string' ? { code: item.code } : {}),
      ...(typeof item.path === 'string' ? { path: item.path } : {}),
      ...(typeof item.message === 'string' ? { message: item.message } : {}),
    };
  });
}


function App() {
  const pathPreview = () => location.pathname.match(/^\/creator\/preview\/([^/]+)/)?.[1];
  const hash = ref(pathPreview() ? `#/preview/${pathPreview()}` : location.hash || '#/');
  const loading = ref(false), busy = ref(false), signing = ref(false);
  const error = ref(''), notice = ref(''), csrf = ref('');
  const agreement = ref<Agreement | null>(null), accepted = ref(false);
  const apps = ref<AppItem[]>([]), app = ref<AppItem | null>(null);
  const releases = ref<Release[]>([]), release = ref<Release | null>(null);
  const reviewNotes = ref<Record<string, string>>({});
  const file = ref<File | null>(null), uploadProgress = ref(0);
  const validationErrors = ref<Diagnostic[]>([]), validationWarnings = ref<Diagnostic[]>([]);
  const previewUrl = ref(''), previewSession = ref(''), qrUrl = ref('');
  const nicknameAuth = ref(false);
  const createOpen = ref(false), newAppName = ref(''), newAppId = ref('');
  const candidateVersion = ref('');
  const previewFrame = ref<HTMLIFrameElement | null>(null);
  let previewGeneration = 0;
  let previewMessage: ((event: MessageEvent) => void) | null = null;

  const route = (): PageRoute => {
    const value = hash.value.split('?')[0];
    const preview = value.match(/^#\/preview\/([^/]+)$/);
    if (preview) return { page: 'preview', ticketId: decodeURIComponent(preview[1]) };
    const releaseRoute = value.match(/^#\/apps\/([^/]+)\/releases\/([^/]+)$/);
    if (releaseRoute) return { page: 'release', appId: decodeURIComponent(releaseRoute[1]), releaseId: decodeURIComponent(releaseRoute[2]) };
    const appRoute = value.match(/^#\/apps\/([^/]+)\/(upload|status)$/);
    if (appRoute) {
      const appId = decodeURIComponent(appRoute[1]);
      return appRoute[2] === 'upload' ? { page: 'upload', appId } : { page: 'status', appId };
    }
    return { page: value === '#/agreement' ? 'agreement' : 'home' };
  };

  const navigate = () => {
    hash.value = pathPreview() ? `#/preview/${pathPreview()}` : location.hash || '#/';
    error.value = '';
    notice.value = '';
    validationErrors.value = [];
    validationWarnings.value = [];
    void load();
  };


  async function call(apiPath: string, method = 'POST', input?: unknown): Promise<unknown> {
    try {
      return await platform(apiPath, { method, input, csrfToken: csrf.value });
    } catch (failure) {
      if (record(failure).code === 'CREATOR_QUALIFICATION_REQUIRED' && agreement.value) {
        agreement.value = { ...agreement.value, signed: false };
      }
      throw failure;
    }
  }

  function clearPreviewBridge() {
    previewGeneration += 1;
    if (previewMessage) window.removeEventListener('message', previewMessage);
    previewMessage = null;
    previewSession.value = '';
  }

  function frameOptions(frame: HTMLIFrameElement) {
    const width = frame.clientWidth, height = frame.clientHeight;
    return {
      miniToolEnv: {
        buildVersion: 1,
        windowInfo: {
          pixelRatio: window.devicePixelRatio,
          screenWidth: screen.width,
          screenHeight: screen.height,
          windowWidth: width,
          windowHeight: height,
          statusBarHeight: 0,
          screenTop: frame.getBoundingClientRect().top,
          safeArea: { left: 0, top: 0, right: width, bottom: height, width, height },
          gestureArea: { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 },
          menuButtons: { back: null, me: null, share: null, capsule: null },
        },
      },
    };
  }

  async function load() {
    const generation = ++previewGeneration;
    if (previewMessage) window.removeEventListener('message', previewMessage);
    previewMessage = null;
    previewSession.value = '';
    loading.value = true;
    error.value = '';
    try {
      const session = record(await platform('/auth/session'));
      if (typeof session.csrfToken !== 'string') throw Error('登录状态无效');
      csrf.value = session.csrfToken;
      agreement.value = await platform('/creator/agreement') as Agreement;
      const current = route();
      if (current.page === 'preview') {
        const secret = decodeURIComponent(location.hash.slice(1));
        const consumed = record(await call(`/preview/tickets/${encodeURIComponent(current.ticketId)}/consume`, 'POST', { secret }));
        const appId = consumed.appId, version = consumed.version, sessionId = consumed.previewSession, entryUrl = consumed.entryUrl;
        const policy = record(consumed.framePolicy);
        const frameAncestors = Array.isArray(policy.frameAncestors) ? policy.frameAncestors : [];
        if (generation !== previewGeneration) return;
        if (typeof appId !== 'string' || !/^[a-z][a-z0-9.-]{2,95}$/.test(appId) ||
            typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version) ||
            typeof sessionId !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(sessionId) ||
            typeof entryUrl !== 'string' || !validPreviewEntry(entryUrl, sessionId) ||
            policy.sandbox !== 'allow-scripts' || !frameAncestors.includes(location.origin)) {
          throw Error('预览运行地址或授权信息无效');
        }
        const identity = await createIdentityApi().session() as { user: { userId: string }; csrfToken: string };
        if (!identity.user?.userId || identity.csrfToken !== csrf.value) throw Error('登录状态已变更');
        if (generation !== previewGeneration) return;
        const frameToken = Array.from(crypto.getRandomValues(new Uint8Array(24)), value => value.toString(16).padStart(2, '0')).join('');
        const storageMethods: Record<string, true> = { setStorage: true, getStorage: true, getStorageInfo: true, removeStorage: true, clearStorage: true };
        // ':' is not a valid production app ID character; preview cannot read or clear its published app's data.
        const previewStorageId = `preview:${appId}`;
        const verifyIdentity = async () => {
          const latest = await createIdentityApi().session() as { user: { userId: string }; csrfToken: string };
          if (latest.user.userId !== identity.user.userId || latest.csrfToken !== identity.csrfToken) throw Error('登录状态已变更');
        };
        previewMessage = event => {
          const frame = previewFrame.value;
          const target = frame?.contentWindow;
          const data = record(event.data);
          if (!frame || !target || event.source !== target || event.origin !== 'null' || data.aitab !== 1) return;
          if (data.method === 'aitab.hello') {
            target.postMessage({
              aitab: 1,
              method: 'aitab.init',
              args: {
                sdkVersion: 1,
                appId,
                version,
                launchOptions: frameOptions(frame),
                frameToken,
                services: false,
                ai: false,
              },
            }, '*');
            return;
          }
          const requestId = data.id, method = data.method;
          if (typeof requestId !== 'string' || typeof method !== 'string' ||
              data.frameToken !== frameToken || !Object.prototype.hasOwnProperty.call(storageMethods, method)) return;
          const args = record(data.args);
          void (async () => {
            try {
              await verifyIdentity();
              const result = await zipStorage(identity.user.userId, previewStorageId, method, args);
              await verifyIdentity();
              const activeFrame = previewFrame.value?.contentWindow;
              if (activeFrame && activeFrame === event.source) {
                activeFrame.postMessage({ aitab: 1, id: requestId, ok: true, data: result }, '*');
              }
            } catch (failure) {
              const detail = record(failure);
              const activeFrame = previewFrame.value?.contentWindow;
              if (activeFrame && activeFrame === event.source) {
                activeFrame.postMessage({
                  aitab: 1,
                  id: requestId,
                  ok: false,
                  err: {
                    errMsg: `${method}:fail ${message(failure, '本地缓存操作失败')}`,
                    ...(typeof detail.code === 'string' || typeof detail.code === 'number' ? { errCode: detail.code } : {}),
                  },
                }, '*');
              }
            }
          })();
        };
        window.addEventListener('message', previewMessage);
        previewSession.value = entryUrl;
        return;
      }
      clearPreviewBridge();
      if (current.page === 'home') {
        const result = record(await platform('/creator/apps'));
        apps.value = Array.isArray(result.items) ? result.items as AppItem[] : [];
        return;
      }
      if (!('appId' in current)) return;
      app.value = await platform(`/creator/apps/${encodeURIComponent(current.appId)}`) as AppItem;
      const result = record(await platform(`/creator/apps/${encodeURIComponent(current.appId)}/releases`));
      releases.value = Array.isArray(result.items) ? result.items as Release[] : [];
      if (current.page === 'status') {
        const notes: Record<string, string> = {};
        await Promise.all(releases.value.map(async item => {
          try {
            const response = record(await platform(`/creator/releases/${encodeURIComponent(item.releaseId)}/reviews`));
            const items = Array.isArray(response.items) ? response.items : [];
            notes[item.releaseId] = items.map(value => record(value).comment).filter((value): value is string => typeof value === 'string' && value.length > 0).join('；');
          } catch { /* Keep actual release statuses visible if review history is unavailable. */ }
        }));
        reviewNotes.value = notes;
      }
      if (current.page === 'release' && 'releaseId' in current) {
        release.value = await platform(`/creator/releases/${encodeURIComponent(current.releaseId)}`) as Release;
        nicknameAuth.value = release.value.nicknameAuth;
      } else {
        release.value = null;
      }
    } catch (e) {
      error.value = message(e, '读取失败');
    } finally {
      loading.value = false;
    }
  }

  async function signAgreement() {
    const current = agreement.value;
    if (!current?.signingOpen || current.signed || !accepted.value || signing.value) return;
    signing.value = true;
    error.value = '';
    try {
      await platform('/creator/agreement', {
        method: 'POST',
        input: { version: current.version, sha256: current.sha256 },
        csrfToken: csrf.value,
      });
      accepted.value = false;
      await load();
      notice.value = '协议签署已记录';
    } catch (e) {
      error.value = message(e, '签署失败，请重试');
    } finally {
      signing.value = false;
    }
  }

  function putUpload(url: string, method: string, headers: Record<string, string>, data: File, onProgress: (fraction: number) => void) {
    return new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open(method, url);
      for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
      xhr.upload.onprogress = event => { if (event.lengthComputable) onProgress(event.loaded / event.total); };
      xhr.onerror = () => reject(Error('图片传输失败'));
      xhr.onload = () => xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(Error(`图片存储返回 ${xhr.status}`));
      xhr.send(data);
    });
  }

  function uploadPackageRequest(releaseId: string, archive: File): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', `/api/v1/creator/releases/${encodeURIComponent(releaseId)}/package`);
      xhr.setRequestHeader('Accept', 'application/json');
      xhr.setRequestHeader('Content-Type', 'application/zip');
      xhr.setRequestHeader('X-CSRF-Token', csrf.value);
      xhr.upload.onprogress = event => {
        if (event.lengthComputable) uploadProgress.value = Math.round(event.loaded / event.total * 100);
      };
      xhr.onerror = () => reject(Error('包上传连接失败'));
      xhr.onload = () => {
        let payload: unknown = null;
        try { payload = JSON.parse(xhr.responseText); } catch { payload = null; }
        const response = record(payload);
        if (xhr.status >= 200 && xhr.status < 300 && response.data !== undefined) {
          resolve(response.data);
          return;
        }
        const detail = record(response.error);
        reject(Object.assign(
          Error(typeof detail.message === 'string' ? detail.message : typeof response.msg === 'string' ? response.msg : `包上传失败（${xhr.status}）`),
          { data: response.error ?? response.data, code: detail.code },
        ));
      };
      xhr.send(archive);
    });
  }

  async function upload() {
    const current = route();
    if (!agreement.value?.signed) { error.value = '请先签署正式创作者协议'; return; }
    const archive = file.value;
    if (!archive || !('appId' in current)) { error.value = '请选择 zip 文件'; return; }
    if (archive.size > MAX_PACKAGE_BYTES) {
      error.value = `包体积不能超过 ${PACKAGE_SIZE_LABEL}`;
      return;
    }
    const version = candidateVersion.value.trim();
    if (!version) { error.value = '请输入候选版本号'; return; }
    busy.value = true;
    uploadProgress.value = 0;
    validationErrors.value = [];
    validationWarnings.value = [];
    error.value = '';
    try {
      const existing = releases.value.find(item => item.version === version && item.packageBytes == null && item.status === 'candidate');
      const candidate = existing || toRelease(await call('/creator/releases', 'POST', {
        appId: current.appId,
        version,
        channel: 'stable',
        nicknameAuth: nicknameAuth.value,
      }));
      const uploaded = toRelease(await uploadPackageRequest(candidate.releaseId, archive));
      release.value = uploaded;
      validationErrors.value = uploaded.report?.errors || [];
      validationWarnings.value = uploaded.report?.warnings || [];
      location.hash = `#/apps/${encodeURIComponent(current.appId)}/releases/${encodeURIComponent(candidate.releaseId)}`;
    } catch (e: unknown) {
      const failure = record(e);
      const detail = record(failure.data);
      validationErrors.value = diagnosticList(detail.errors);
      if (!validationErrors.value.length && e instanceof Error && typeof failure.code === 'string') {
        validationErrors.value = [{ code: failure.code, message: e.message }];
      }
      validationWarnings.value = diagnosticList(detail.warnings);
      error.value = message(e, '包上传或校验失败');
    } finally {
      busy.value = false;
    }
  }

  async function uploadImage(slot: 'icon' | 'cover', image: File) {
    if (!agreement.value?.signed) { error.value = '请先签署正式创作者协议'; return; }
    const current = route();
    if (!('appId' in current) || !image.type.startsWith('image/')) { error.value = '请选择图片文件'; return; }
    busy.value = true;
    error.value = '';
    uploadProgress.value = 0;
    try {
      const bytes = await image.arrayBuffer();
      const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), value => value.toString(16).padStart(2, '0')).join('');
      const intent = record(await call('/uploads', 'POST', { appId: current.appId, purpose: 'asset', size: image.size, contentType: image.type, sha256: digest }));
      const put = record(intent.put);
      if (intent.mode !== 'single' || typeof intent.uploadId !== 'string' || typeof put.url !== 'string' || typeof put.method !== 'string') {
        throw Error('图片文件过大，暂不支持分片上传');
      }
      const headers = record(put.headers);
      await putUpload(put.url, put.method, Object.fromEntries(Object.entries(headers).filter((entry): entry is [string, string] => typeof entry[1] === 'string')), image, fraction => { uploadProgress.value = Math.round(fraction * 75); });
      await call(`/uploads/${encodeURIComponent(intent.uploadId)}/finalize`);
      const registered = record(await call('/files', 'POST', { uploadId: intent.uploadId, appId: current.appId }));
      if (typeof registered.fileId !== 'string') throw Error('文件登记失败');
      await call(`/creator/apps/${encodeURIComponent(current.appId)}/media`, 'POST', { fileId: registered.fileId, slot });
      uploadProgress.value = 100;
      notice.value = `${slot === 'icon' ? '图标' : '封面'}已转换，随候选版本审核后公开`;
      app.value = await platform(`/creator/apps/${encodeURIComponent(current.appId)}`) as AppItem;
    } catch (e: unknown) {
      error.value = message(e, '图片上传失败');
    } finally {
      busy.value = false;
    }
  }

  function openCreateApp() {
    if (!agreement.value?.signed) { error.value = '请先签署正式创作者协议'; return; }
    newAppName.value = '';
    newAppId.value = '';
    createOpen.value = true;
  }

  async function createApp() {
    if (!agreement.value?.signed) { error.value = '请先签署正式创作者协议'; return; }
    const name = newAppName.value.trim(), appId = newAppId.value.trim();
    if (!name || !appId) { error.value = '请填写应用名称和应用 ID'; return; }
    busy.value = true;
    try {
      const result = record(await call('/creator/apps', 'POST', { appId, name, kind: 'app' }));
      createOpen.value = false;
      location.hash = `#/apps/${encodeURIComponent(typeof result.appId === 'string' ? result.appId : appId)}/upload`;
    } catch (e: unknown) {
      error.value = message(e, '创建失败');
    } finally {
      busy.value = false;
    }
  }

  async function saveApp() {
    const current = route();
    if (!app.value || !('appId' in current)) return;
    busy.value = true;
    try {
      const { name, kind, summary, description, tags, visibility } = app.value;
      await call(`/creator/apps/${encodeURIComponent(current.appId)}`, 'PUT', { name, kind, summary, description, tags, visibility });
      notice.value = '应用资料已保存';
    } catch (e) {
      error.value = message(e, '保存失败');
    } finally {
      busy.value = false;
    }
  }

  async function saveCandidate() {
    if (!release.value) return;
    busy.value = true;
    try {
      await call(`/creator/releases/${encodeURIComponent(release.value.releaseId)}`, 'PUT', { nicknameAuth: nicknameAuth.value });
      notice.value = '授权设置已保存';
    } catch (e) {
      error.value = message(e, '保存失败');
    } finally {
      busy.value = false;
    }
  }

  async function makeQr(value: string) {
    return QRCode.toDataURL(value, { width: 240, margin: 1, errorCorrectionLevel: 'M' });
  }

  async function makePreview() {
    if (!release.value) return;
    busy.value = true;
    previewUrl.value = '';
    qrUrl.value = '';
    try {
      const result = record(await call(`/creator/releases/${encodeURIComponent(release.value.releaseId)}/preview-tickets`, 'POST', { role: 'creator' }));
      previewUrl.value = typeof result.previewUrl === 'string' ? result.previewUrl : '';
      qrUrl.value = previewUrl.value ? await makeQr(previewUrl.value) : '';
      notice.value = previewUrl.value ? '预览票据已创建' : '服务未返回预览地址';
    } catch (e: unknown) {
      error.value = message(e, '预览票据创建失败');
    } finally {
      busy.value = false;
    }
  }

  async function submit() {
    if (!release.value) return;
    busy.value = true;
    try {
      await call(`/creator/releases/${encodeURIComponent(release.value.releaseId)}/submit`);
      notice.value = '已提交审核';
      await load();
    } catch (e: unknown) {
      error.value = message(e, '提交失败');
    } finally {
      busy.value = false;
    }
  }

  onMounted(() => { window.addEventListener('hashchange', navigate); void load(); });
  onUnmounted(() => {
    window.removeEventListener('hashchange', navigate);
    clearPreviewBridge();
  });

  function diagnostics(items: Diagnostic[]) {
    if (!items.length) return null;
    return h('ul', { class: 'diagnostics' }, items.map(item => h('li', [
      item.code ? h('code', item.code) : null,
      item.path ? h('code', item.path) : null,
      h('span', item.message || ''),
    ])));
  }

  function home() {
    return h('section', [
      h('div', { class: 'title-row' }, [h('h1', '我的应用'), button('新建应用', openCreateApp, !agreement.value?.signed)]),
      h(Modal, { open: createOpen.value, title: '新建应用', okText: '创建', cancelText: '取消', confirmLoading: busy.value, onOk: createApp, onCancel: () => { createOpen.value = false; } }, () => h('div', { class: 'form-grid' }, [
        h('label', ['应用名称', h(Input, { value: newAppName.value, maxlength: 120, onChange: (event: unknown) => { newAppName.value = inputValue(event); } })]),
        h('label', ['应用 ID', h(Input, { value: newAppId.value, placeholder: '小写字母、数字、点或连字符', onChange: (event: unknown) => { newAppId.value = inputValue(event); } })]),
      ])),
      h('nav', { class: 'creator-nav' }, [link('#/', '应用列表'), link('#/agreement', '创作者协议')]),
      h('div', { class: 'rule-links' }, [
        link('/creator/guide/skill.zip', '下载 Skill'),
        h(Button, { onClick: async () => {
          try {
            await navigator.clipboard.writeText(`请按 AiTab 包规范 v3.1 改写我的网页应用，目标是一个可上传的 zip 包。\n规范：https://web.aitab.de/creator/guide/spec.html\n下载 Skill：https://web.aitab.de/creator/guide/skill.zip\n1. 根目录放 aitab.manifest.json 与唯一 index.html，资源全部相对路径。\n2. 不访问外网、不用 fetch/XMLHttpRequest；资源放进包。\n3. 不写内联 script 或行内事件，脚本放外部 .js。\n4. 不用 localStorage、sessionStorage、indexedDB 或 cookie；数据能力按 Skill 说明调用 window.aitab。\n5. 调用平台能力前检查对象与方法，处理失败，不用私有接口或外部请求回退。\n6. 不开新窗口、不跳转、不嵌套 iframe、不下载文件。\n7. 用 node aitab-check.mjs 校验，通过后再打包为 zip。`);
            notice.value = '改写口令已复制';
          } catch (e) { error.value = message(e, '复制失败，请检查剪贴板权限'); }
        } }, () => '复制 AI 改写口令'),
        link('/creator/guide/spec.html', '规范一页'),
        link('/creator/aitab-check.mjs', '校验器'),
      ]),
      agreement.value?.version === 'draft-0'
        ? h('div', { class: 'draft-sign-row' }, [h(Checkbox, { disabled: true, 'aria-label': '协议草案' }), link('#/agreement', '协议草案')])
        : null,
      !agreement.value?.signed && agreement.value?.version !== 'draft-0'
        ? h('div', { class: 'signing-panel' }, [
          h(Checkbox, { checked: accepted.value, 'onUpdate:checked': (value: boolean) => { accepted.value = value; } }, () => '我已阅读'),
          link('#/agreement', '创作者协议'),
          h(Button, { type: 'primary', loading: signing.value, disabled: !accepted.value || !agreement.value?.signingOpen, onClick: signAgreement }, () => '确认签署'),
        ])
        : null,
      ...apps.value.map(item => h('article', { class: 'app-row' }, [
        item.iconUrl ? h('img', { src: item.iconUrl, alt: '' }) : h('span', { class: 'app-icon' }, item.name?.slice(0, 1) || 'A'),
        h('strong', item.name),
        h('span', label[item.status || ''] || item.status || '草稿'),
        h('span', item.version || '未上架'),
        h('span', item.kind),
        link(`#/apps/${encodeURIComponent(item.appId)}/status`, '版本状态'),
        link(`#/apps/${encodeURIComponent(item.appId)}/upload`, '上传更新'),
      ])),
    ]);
  }

  function uploadPage() {
    const current = route();
    const appId = 'appId' in current ? current.appId : '';
    return h('section', [
      h('div', { class: 'title-row' }, [h('h1', '上传与更新'), link('#/', '我的应用')]),
      h('nav', { class: 'creator-nav' }, [link('#/', '应用列表'), link(`#/apps/${encodeURIComponent(appId)}/status`, '审核状态')]),
      h('p', { class: 'field-line' }, `应用：${app.value?.name || appId}`),
      !agreement.value?.signed ? h(Alert, { type: 'warning', showIcon: true, message: '签署当前创作者协议后方可保存资料或上传。' }) : null,
      h('div', { class: 'upload-box' }, [
        error.value ? h(Alert, { type: 'error', showIcon: true, message: error.value }) : null,
        h('label', ['候选版本号', h(Input, { value: candidateVersion.value, placeholder: 'x.y.z', onChange: (event: unknown) => { candidateVersion.value = inputValue(event); } })]),
        h(Upload, { accept: '.zip', maxCount: 1, beforeUpload: (value: File) => {
          if (value.size > MAX_PACKAGE_BYTES) {
            file.value = null;
            error.value = `包体积不能超过 ${PACKAGE_SIZE_LABEL}`;
            return Upload.LIST_IGNORE;
          }
          file.value = value;
          error.value = '';
          validationErrors.value = [];
          validationWarnings.value = [];
          return false;
        }, onRemove: () => { file.value = null; } },
          () => h(Button, { disabled: !agreement.value?.signed || busy.value }, () => file.value?.name || '选择 zip')),
        h('span', { class: 'field-line' }, `ZIP 最大 ${PACKAGE_SIZE_LABEL}`),
        h(Progress, { percent: uploadProgress.value }),
        button('上传并校验', upload, !file.value || !agreement.value?.signed || busy.value),
        diagnostics(validationErrors.value),
        diagnostics(validationWarnings.value),
      ]),
      app.value ? h('div', { class: 'form-grid' }, [
        h('label', ['名称', h(Input, { maxlength: 120, value: app.value.name, onChange: (event: unknown) => { if (app.value) app.value.name = inputValue(event); } })]),
        h('label', { for: 'creator-app-kind' }, ['分类', h(UiSelect, { id: 'creator-app-kind', value: app.value.kind || 'app', options: [{ value: 'app', label: '应用' }, { value: 'game', label: '游戏' }], onChange: (value: string) => { if (app.value) app.value.kind = value; } })]),
        h('label', ['简介', h(Input, { maxlength: 400, value: app.value.summary, onChange: (event: unknown) => { if (app.value) app.value.summary = inputValue(event); } })]),
        h('label', ['详情', h(Input.TextArea, { maxlength: 20000, value: app.value.description, onChange: (event: unknown) => { if (app.value) app.value.description = inputValue(event); } })]),
        h('label', ['图标', h(Upload, { accept: 'image/png,image/jpeg,image/webp,image/gif', maxCount: 1, showUploadList: false, beforeUpload: async (value: File) => { await uploadImage('icon', value); return false; } },
          () => h(Button, { disabled: !agreement.value?.signed || busy.value }, () => app.value?.iconUrl ? '更换图标' : '上传图标'))]),
        h('label', ['封面', h(Upload, { accept: 'image/png,image/jpeg,image/webp,image/gif', maxCount: 1, showUploadList: false, beforeUpload: async (value: File) => { await uploadImage('cover', value); return false; } },
          () => h(Button, { disabled: !agreement.value?.signed || busy.value }, () => app.value?.coverUrl ? '更换封面' : '上传封面'))]),
        h('label', ['标签（逗号分隔）', h(Input, { value: (app.value.tags || []).join(','), onChange: (event: unknown) => { if (app.value) app.value.tags = inputValue(event).split(',').filter(Boolean); } })]),
        h('label', ['可见范围', h(UiSelect, { value: app.value.visibility || 'private', options: ['public', 'invitation', 'private'].map(value => ({ value, label: value })), onChange: (value: string) => { if (app.value) app.value.visibility = value; } })]),
        h(Checkbox, { checked: nicknameAuth.value, 'onUpdate:checked': (value: boolean) => { nicknameAuth.value = value; } }, () => '允许使用用户头像昵称（排行榜授权）'),
        button('保存应用资料', saveApp, !agreement.value?.signed || busy.value),
      ]) : null,
    ]);
  }

  function releasePage() {
    const current = release.value;
    if (!current) return h('section', [h('h1', '提交审核'), h(Spin), '正在读取候选版本…']);
    const manifest = current.manifest || {};
    const report = current.report || {};
    return h('section', [
      h('div', { class: 'title-row' }, [h('h1', '提交审核'), link(`#/apps/${encodeURIComponent(current.appId)}/status`, '审核状态')]),
      h('nav', { class: 'creator-nav' }, [link('#/', '应用列表'), link(`#/apps/${encodeURIComponent(current.appId)}/upload`, '上传更新')]),
      h('article', { class: 'release-summary' }, [
        h('strong', `${current.version} · ${label[current.status] || current.status}`),
        h('span', `包大小：${current.packageBytes == null ? '未上传' : `${current.packageBytes.toLocaleString()} 字节`}`),
        h('span', `入口：${manifest.entry || '—'}`),
        h('span', `设备：${Object.keys(manifest.devices || {}).join('、') || '—'}`),
        h('span', `名称：${manifest.name || '—'}`),
      ]),
      diagnostics(report.errors || validationErrors.value),
      diagnostics(report.warnings || validationWarnings.value),
      h(Checkbox, { checked: nicknameAuth.value, 'onUpdate:checked': (value: boolean) => { nicknameAuth.value = value; } }, () => '允许使用用户头像昵称（排行榜授权）'),
      button('保存授权设置', saveCandidate, busy.value || !agreement.value?.signed),
      h('div', { class: 'preview-controls' }, [
        button('预览并生成二维码', makePreview, busy.value || !current.packageBytes || !agreement.value?.signed),
        previewUrl.value ? link(previewUrl.value, '在本页打开预览票据') : null,
        qrUrl.value ? h('img', { src: qrUrl.value, alt: '预览二维码', width: 240, height: 240 }) : null,
      ]),
      button('提交审核', submit, busy.value || !current.packageBytes || current.status !== 'candidate' || !agreement.value?.signed),
    ]);
  }

  function statusPage() {
    const current = route();
    return h('section', [
      h('div', { class: 'title-row' }, [h('h1', '审核状态'), link('#/', '我的应用')]),
      h('nav', { class: 'creator-nav' }, [link('#/', '应用列表'), link(`#/apps/${encodeURIComponent('appId' in current ? current.appId : '')}/upload`, '重新上传')]),
      ...releases.value.map(item => h('article', { class: 'app-row release-row' }, [
        h('strong', item.version),
        h(Tag, { color: item.status === 'published' ? 'green' : item.status === 'failed' ? 'red' : 'blue' }, () => label[item.status] || item.status),
        h('span', reviewNotes.value[item.releaseId] || ''),
        link(`#/apps/${encodeURIComponent(item.appId)}/releases/${encodeURIComponent(item.releaseId)}`, '候选详情'),
        ['changes_requested', 'failed'].includes(item.status) ? link(`#/apps/${encodeURIComponent(item.appId)}/upload`, '重新上传') : null,
      ])),
    ]);
  }

  function agreementPage() {
    const current = agreement.value;
    return h('section', [
      h('div', { class: 'title-row' }, [h('h1', '创作者协议'), link('#/', '返回')]),
      current ? h('article', { class: 'agreement-page' }, [
        h('p', current.version),
        h('pre', { class: 'agreement-content' }, current.content),
        current.version === 'draft-0'
          ? h('div', { class: 'draft-sign-row' }, [h(Checkbox, { disabled: true }, () => '协议草案')])
          : h('div', { class: 'sign-controls' }, [
            h(Checkbox, { disabled: current.signed || !current.signingOpen, checked: accepted.value, 'onUpdate:checked': (value: boolean) => { accepted.value = value; } }, () => '我已阅读当前协议'),
            h(Button, { type: 'primary', loading: signing.value, disabled: current.signed || !current.signingOpen || !accepted.value, onClick: signAgreement }, () => current.signed ? '已签署' : '确认签署'),
          ]),
      ]) : null,
    ]);
  }

  if (route().page === 'preview') {
    return () => h('main', { class: 'preview-shell' }, [
      error.value ? h(Alert, { type: 'error', message: error.value }) : null,
      previewSession.value ? h('iframe', { ref: previewFrame, src: previewSession.value, sandbox: 'allow-scripts', referrerpolicy: 'no-referrer' })
        : h('div', { class: 'loading' }, [h(Spin), '正在兑换预览票据…']),
    ]);
  }

  return () => h(ConfigProvider, { theme: { token: { colorPrimary: '#3157c8', borderRadius: 8, fontFamily: 'Inter, "Segoe UI", "Microsoft YaHei", sans-serif' } } }, () =>
    h('main', { class: 'creator-shell' }, [
      h('header', { class: 'topbar' }, [
        h('a', { href: '/', class: 'brand' }, [h('span', { class: 'brand-mark' }, 'A'), h('span', 'AiTab 创作者中心')]),
        link('/', '返回主站'),
      ]),
      h('main', { class: 'content' }, [
        error.value ? h(Alert, { type: 'error', showIcon: true, message: error.value, class: 'notice' }) : null,
        notice.value ? h(Alert, { type: 'success', showIcon: true, message: notice.value, class: 'notice' }) : null,
        loading.value ? h('div', { class: 'loading' }, [h(Spin), '正在加载…'])
          : route().page === 'agreement' ? agreementPage()
            : route().page === 'home' ? home()
              : route().page === 'upload' ? uploadPage()
                : route().page === 'release' ? releasePage()
                  : route().page === 'status' ? statusPage() : home(),
      ]),
      h('footer', 'AiTab 创作者中心'),
    ]));
}

createApp({ setup: App }).mount('#creator-app');
