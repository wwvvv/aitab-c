<script setup lang="ts">
import {BasicLayout} from '@vben/layouts';
import {useUserStore} from '@vben/stores';
const user = useUserStore();
</script>
<template><BasicLayout><template #user-dropdown>{{ user.userInfo?.username }}</template></BasicLayout></template>
