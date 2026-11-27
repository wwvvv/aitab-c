<script lang="ts" setup>
import { computed, reactive, ref } from 'vue';
import { AuthenticationLoginExpiredModal } from '@vben/common-ui';
import { LockKeyhole } from '@vben/icons';
import { BasicLayout, UserDropdown } from '@vben/layouts';
import { preferences } from '@vben/preferences';
import { useAccessStore, useUserStore } from '@vben/stores';
import { Alert, InputPassword, Modal, message } from 'ant-design-vue';
import { changePasswordApi } from '#/api';
import { useAuthStore } from '#/store';
import LoginForm from '#/views/_core/authentication/login.vue';

const userStore = useUserStore();
const authStore = useAuthStore();
const accessStore = useAccessStore();
const avatar = computed(() => userStore.userInfo?.avatar || preferences.app.defaultAvatar);
const passwordDialogOpen = ref(false);
const passwordSubmitting = ref(false);
const passwordError = ref('');
const passwordForm = reactive({ currentPassword: '', newPassword: '', confirmPassword: '' });
const userMenus = [{ text: '修改密码', icon: LockKeyhole, handler: openPasswordDialog }];

async function handleLogout() { await authStore.logout(false); }

function clearPasswordForm() {
  passwordForm.currentPassword = '';
  passwordForm.newPassword = '';
  passwordForm.confirmPassword = '';
}

function openPasswordDialog() {
  if (passwordSubmitting.value) return;
  clearPasswordForm();
  passwordError.value = '';
  passwordDialogOpen.value = true;
}

function closePasswordDialog() {
  if (passwordSubmitting.value) return;
  passwordDialogOpen.value = false;
  clearPasswordForm();
  passwordError.value = '';
}

async function submitPassword() {
  if (passwordSubmitting.value) return;
  passwordError.value = '';
  const { currentPassword, newPassword, confirmPassword } = passwordForm;
  if (!currentPassword) {
    passwordError.value = '请输入当前密码';
    return;
  }
  if (newPassword.length < 8) {
    passwordError.value = '新密码至少8个字符';
    return;
  }
  if (new TextEncoder().encode(newPassword).length > 72) {
    passwordError.value = '新密码最多72字节，请缩短后重试';
    return;
  }
  if (newPassword.includes('\0')) {
    passwordError.value = '新密码不能包含空字符';
    return;
  }
  if (!confirmPassword) {
    passwordError.value = '请再次输入新密码';
    return;
  }
  if (newPassword !== confirmPassword) {
    passwordError.value = '两次输入的新密码不一致';
    return;
  }

  passwordSubmitting.value = true;
  try {
    await changePasswordApi({ currentPassword, newPassword });
    clearPasswordForm();
    passwordDialogOpen.value = false;
    await authStore.clearSessionAndRedirect(false);
    message.success('密码已修改，请重新登录');
  } catch (error) {
    const status = (error as { status?: number } | null)?.status;
    passwordError.value = status === 401
      ? '登录已失效，请重新登录后再试'
      : status === 403
        ? '请求校验失败，请刷新页面后重试'
        : status === 429
          ? '操作过于频繁，请稍后重试'
          : error instanceof Error ? error.message : '修改密码失败，请稍后重试';
  } finally {
    passwordSubmitting.value = false;
  }
}
</script>
<template>
  <BasicLayout :avatar :text="userStore.userInfo?.realName" @clear-preferences-and-logout="handleLogout" @logout="handleLogout">
    <template #user-dropdown>
      <UserDropdown :avatar :menus="userMenus" :text="userStore.userInfo?.realName" description="AiTab 管理员" tag-text="管理员" @clear-preferences-and-logout="handleLogout" @logout="handleLogout" />
    </template>
    <template #extra>
      <AuthenticationLoginExpiredModal v-model:open="accessStore.loginExpired" :avatar><LoginForm /></AuthenticationLoginExpiredModal>
    </template>
  </BasicLayout>
  <Modal
    v-model:open="passwordDialogOpen"
    title="修改密码"
    ok-text="修改密码"
    cancel-text="取消"
    :confirm-loading="passwordSubmitting"
    :closable="!passwordSubmitting"
    :keyboard="!passwordSubmitting"
    :mask-closable="!passwordSubmitting"
    :cancel-button-props="{ disabled: passwordSubmitting }"
    @ok="submitPassword"
    @cancel="closePasswordDialog"
  >
    <p class="mb-4 text-muted-foreground">修改后需要重新登录。新密码至少8个字符，最多72字节。</p>
    <Alert v-if="passwordError" :message="passwordError" type="error" show-icon class="mb-4" />
    <div class="space-y-4">
      <div>
        <label for="self-current-password" class="mb-2 block">当前密码</label>
        <InputPassword id="self-current-password" v-model:value="passwordForm.currentPassword" autocomplete="current-password" placeholder="请输入当前密码" :disabled="passwordSubmitting" @press-enter="submitPassword" />
      </div>
      <div>
        <label for="self-new-password" class="mb-2 block">新密码</label>
        <InputPassword id="self-new-password" v-model:value="passwordForm.newPassword" autocomplete="new-password" placeholder="请输入新密码" :disabled="passwordSubmitting" @press-enter="submitPassword" />
      </div>
      <div>
        <label for="self-confirm-password" class="mb-2 block">重复新密码</label>
        <InputPassword id="self-confirm-password" v-model:value="passwordForm.confirmPassword" autocomplete="new-password" placeholder="请再次输入新密码" :disabled="passwordSubmitting" @press-enter="submitPassword" />
      </div>
    </div>
  </Modal>
</template>
