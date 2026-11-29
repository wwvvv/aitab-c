<script setup lang="ts">
import {takePreviewSecret} from '../preview-secret';
import {ref} from 'vue';
import CreatorPage from '../CreatorPage.vue';
import {useCreator} from '../useCreator';
import {platform} from '../session';
import {onUnmounted} from 'vue';
import {useRoute} from 'vue-router';
import { createIdentityApi } from '../../../../../webos/ddli-lite/src/browser/identity-api.mjs';
import { zipStorage } from '../../../../../webos/ddli-lite/src/browser/zip-storage.mjs';
import {record,message} from '../models';
const {csrf,loading,error,call,initialize}=useCreator();
const ticketId=String(useRoute().params.id),previewSession=ref('');
  const previewFrame = ref<HTMLIFrameElement | null>(null);
  let previewGeneration = 0;
  let previewMessage: ((event: MessageEvent) => void) | null = null;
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
initialize(async()=>{const generation=++previewGeneration;
const secret = takePreviewSecret();
const consumed = record(await call(`/preview/tickets/${encodeURIComponent(ticketId)}/consume`, 'POST', { secret }));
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
});
onUnmounted(clearPreviewBridge);
</script>

<template>
<CreatorPage title="运行预览" :error="error" :loading="loading"><iframe v-if="previewSession" ref="previewFrame" :src="previewSession" title="应用预览" sandbox="allow-scripts" referrerpolicy="no-referrer" class="min-h-[65vh] w-full border-0"/></CreatorPage>
</template>
