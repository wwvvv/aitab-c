import {onMounted, ref} from 'vue';
import {platform, redirectToDesktopLogin} from './session';
import {message, record, type Agreement} from './models';

export function useCreator() {
  const agreement = ref<Agreement>();
  const csrf = ref(''), error = ref(''), notice = ref(''), busy = ref(false), loading = ref(true);
  function initialize(load?: () => Promise<void>) {
    onMounted(async () => {
      try {
        const session = await platform<{csrfToken:string}>('/auth/session');
        csrf.value = session.csrfToken;
        agreement.value = await platform<Agreement>('/creator/agreement');
        await load?.();
      } catch (cause) {
        if (record(cause).status === 401) redirectToDesktopLogin();
        else error.value = message(cause, '读取失败');
      } finally { loading.value = false; }
    });
  }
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
  return {agreement, csrf, error, notice, busy, loading, initialize, call};
}
