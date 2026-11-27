<script lang="ts" setup>
import {AuthenticationLogin,z} from '@vben/common-ui';
import {useAuthStore} from '#/store';
const auth=useAuthStore();
const schema=[{component:'VbenInput',fieldName:'username',label:'用户名',rules:z.string().min(3),componentProps:{placeholder:'管理员用户名'}},{component:'VbenInputPassword',fieldName:'password',label:'密码',rules:z.string().min(1),componentProps:{placeholder:'密码'}}];
</script>
<template><AuthenticationLogin :form-schema="schema" :loading="auth.loginLoading" :show-code-login="false" :show-qrcode-login="false" :show-third-party-login="false" :show-register="false" :show-forget-password="false" @submit="auth.authLogin" /></template>
