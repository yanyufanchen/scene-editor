<script setup lang="ts">
import { useProjectStore } from '@/stores/project';
import { useUiStore } from '@/stores/ui';

const project = useProjectStore();
const ui = useUiStore();
</script>

<template>
  <div class="statusbar">
    <span>{{ project.title }}</span>
    <span>FPS {{ ui.stats.fps }}</span>
    <span>Draw {{ ui.stats.drawCalls }}</span>
    <span>Tri {{ ui.stats.triangles }}</span>
    <span class="statusbar__spacer" />
    <span>{{ ui.statusText }}</span>
  </div>
</template>