<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { NSpin } from 'naive-ui';
import type { AssetSummary } from '@scene/shared';
import { ModelViewer } from '@/services/modelViewer';

const props = defineProps<{
  asset: AssetSummary;
}>();

const host = ref<HTMLDivElement | null>(null);
const loading = ref(true);
const error = ref('');

const hint = '拖拽旋转 · 滚轮缩放';

let modelViewer: ModelViewer | null = null;

onMounted(async () => {
  if (!host.value) return;
  try {
    modelViewer = new ModelViewer(host.value);
    await modelViewer.load(props.asset.uri, props.asset.ext);
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    loading.value = false;
  }
});

onBeforeUnmount(() => {
  modelViewer?.dispose();
  modelViewer = null;
});
</script>

<template>
  <div class="asset-viewer">
    <div ref="host" class="asset-viewer__canvas" />

    <div v-if="loading" class="asset-viewer__mask">
      <n-spin size="small" />
      <span>加载中…</span>
    </div>
    <div v-if="error" class="asset-viewer__error">{{ error }}</div>
    <div v-if="!error && !loading" class="asset-viewer__hint">{{ hint }}</div>
  </div>
</template>

<style scoped>
.asset-viewer {
  position: relative;
  width: 100%;
  height: 460px;
  overflow: hidden;
  border-radius: 8px;
  background: #151519;
}

.asset-viewer__canvas {
  position: absolute;
  inset: 0;
}

.asset-viewer__mask {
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

.asset-viewer__error {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  text-align: center;
  font-size: 13px;
  color: #ff8a8a;
  background: rgba(21, 21, 25, 0.85);
}

.asset-viewer__hint {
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