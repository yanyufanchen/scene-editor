<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { NSpin } from 'naive-ui';
import type { MaterialDefinition } from '@scene/shared';
import { MaterialViewer } from '@/services/materialViewer';

const props = defineProps<{
  definition: MaterialDefinition;
}>();

const host = ref<HTMLDivElement | null>(null);
const loading = ref(true);

const hint = '拖拽旋转 · 滚轮缩放';

let materialViewer: MaterialViewer | null = null;

onMounted(async () => {
  if (!host.value) return;
  materialViewer = new MaterialViewer(host.value);
  await materialViewer.load(props.definition);
  loading.value = false;
});

onBeforeUnmount(() => {
  materialViewer?.dispose();
  materialViewer = null;
});
</script>

<template>
  <div class="material-preview">
    <div ref="host" class="material-preview__canvas" />

    <div v-if="loading" class="material-preview__mask">
      <n-spin size="small" />
      <span>加载中…</span>
    </div>
    <div v-else class="material-preview__hint">{{ hint }}</div>
  </div>
</template>

<style scoped>
.material-preview {
  position: relative;
  width: 100%;
  height: 460px;
  overflow: hidden;
  border-radius: 8px;
  background: #151519;
}

.material-preview__canvas {
  position: absolute;
  inset: 0;
}

.material-preview__mask {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  font-size: 12px;
  color: #9aa0aa;
  background: rgba(21, 21, 25, 0.6);
}

.material-preview__hint {
  position: absolute;
  left: 12px;
  bottom: 10px;
  padding: 2px 8px;
  font-size: 11px;
  color: #7d838d;
  background: rgba(24, 24, 28, 0.7);
  border-radius: 10px;
}
</style>