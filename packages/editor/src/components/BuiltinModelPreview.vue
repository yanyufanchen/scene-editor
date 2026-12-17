<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import type { ModelType } from '@scene/shared';
import { buildBuiltinModelObject, ModelViewer } from '@/services/modelViewer';

const props = defineProps<{
  type: ModelType;
  /** 标绘资源 config id（可选），用于预览指定资源的贴图与配色。 */
  resourceId?: string;
}>();

const host = ref<HTMLDivElement | null>(null);

const hint = '拖拽旋转 · 滚轮缩放';

let modelViewer: ModelViewer | null = null;

onMounted(() => {
  if (!host.value) return;
  modelViewer = new ModelViewer(host.value);
  modelViewer.loadObject(buildBuiltinModelObject(props.type, props.resourceId));
});

onBeforeUnmount(() => {
  modelViewer?.dispose();
  modelViewer = null;
});
</script>

<template>
  <div class="builtin-model-preview">
    <div ref="host" class="builtin-model-preview__canvas" />
    <div class="builtin-model-preview__hint">{{ hint }}</div>
  </div>
</template>

<style scoped>
.builtin-model-preview {
  position: relative;
  width: 100%;
  height: 460px;
  overflow: hidden;
  border-radius: 8px;
  background: #151519;
}

.builtin-model-preview__canvas {
  position: absolute;
  inset: 0;
}

.builtin-model-preview__hint {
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