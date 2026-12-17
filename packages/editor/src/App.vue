<script setup lang="ts">
import { NConfigProvider, darkTheme, dateZhCN, zhCN } from 'naive-ui';
</script>

<template>
  <n-config-provider :theme="darkTheme" :locale="zhCN" :date-locale="dateZhCN">
    <router-view />
  </n-config-provider>
</template>