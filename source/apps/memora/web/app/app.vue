<script setup lang="ts">
const hosted = useRuntimeConfig().public.aitabMode
</script>

<template>
  <AitabApp v-if="hosted" />
  <OriginalApp v-else />
</template>
