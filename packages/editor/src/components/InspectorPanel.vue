<script setup lang="ts">
import { computed } from 'vue';
import GlobalConfigPanel from '@/components/GlobalConfigPanel.vue';
import ModelInspector from '@/components/ModelInspector.vue';
import TerrainPanel from '@/components/TerrainPanel.vue';
import { useProjectStore } from '@/stores/project';

const project = useProjectStore();
const selected = computed(() => project.selectedModel);
const terrainTool = computed(() => project.activeTool === 'terrain');
const terrainSelected = computed(() => project.terrainSelected);
const showTerrain = computed(() => terrainTool.value || terrainSelected.value);
</script>

<template>
  <aside class="panel inspector-panel">
    <TerrainPanel v-if="showTerrain" />

    <ModelInspector v-if="selected" :key="selected.id" :model="selected" />

    <template v-else-if="!terrainSelected">
      <div class="panel-title">全局配置</div>
      <div class="inspector-hint">未选中对象，以下配置作用于整个场景</div>
      <GlobalConfigPanel />
    </template>
  </aside>
</template>

<style scoped>
.inspector-panel {
  overflow: auto;
}

.inspector-hint {
  margin-bottom: 8px;
  font-size: 11px;
  color: #7d838d;
}
</style>