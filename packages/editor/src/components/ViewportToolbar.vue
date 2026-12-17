<script setup lang="ts">
import { computed } from 'vue';
import { NButton, NTooltip } from 'naive-ui';
import { EDITOR_TOOL_DEFINITIONS } from '@scene/shared';
import { useProjectStore } from '@/stores/project';

const project = useProjectStore();

const tools = EDITOR_TOOL_DEFINITIONS;
const hasSelection = computed(() => project.selectedModel !== null);
const canFocus = computed(() => hasSelection.value || project.terrainSelected);

const undoHint = computed(() =>
  project.undoLabel ? `撤销：${project.undoLabel}` : '暂无可撤销操作',
);
const redoHint = computed(() =>
  project.redoLabel ? `重做：${project.redoLabel}` : '暂无可重做操作',
);

function focusSelection() {
  project.scene?.focus({ id: project.selectionId });
}

function focusAll() {
  project.scene?.focus({ id: null });
}

function zoom(delta: number) {
  project.scene?.zoom(delta);
}

function toggleLock() {
  const model = project.selectedModel;
  if (!model) return;
  project.updateModel(model.id, { locked: !model.locked }, model.locked ? '解锁模型' : '锁定模型');
}

function toggleVisible() {
  const model = project.selectedModel;
  if (!model) return;
  project.updateModel(model.id, { visible: !model.visible }, model.visible ? '隐藏模型' : '显示模型');
}

function removeSelection() {
  const model = project.selectedModel;
  if (!model) return;
  project.removeModel(model.id);
}
</script>

<template>
  <div class="viewport-toolbar">
    <div class="viewport-toolbar__group">
      <n-tooltip v-for="tool in tools" :key="tool.id" trigger="hover" placement="bottom">
        <template #trigger>
          <n-button
            size="small"
            :type="project.activeTool === tool.id ? 'primary' : 'default'"
            @click="project.setTool(tool.id)"
          >
            {{ tool.label }}
          </n-button>
        </template>
        {{ tool.hint }}（{{ tool.shortcut }}）
      </n-tooltip>
    </div>

    <div class="viewport-toolbar__divider" />

    <div class="viewport-toolbar__group">
      <n-tooltip trigger="hover" placement="bottom">
        <template #trigger>
          <n-button size="small" :disabled="!project.canUndo" @click="project.undo()">撤销</n-button>
        </template>
        {{ undoHint }}
      </n-tooltip>
      <n-tooltip trigger="hover" placement="bottom">
        <template #trigger>
          <n-button size="small" :disabled="!project.canRedo" @click="project.redo()">重做</n-button>
        </template>
        {{ redoHint }}
      </n-tooltip>
    </div>

    <div class="viewport-toolbar__divider" />

    <div class="viewport-toolbar__group">
      <n-button size="small" @click="zoom(-0.2)">缩小</n-button>
      <n-button size="small" @click="zoom(0.2)">放大</n-button>
      <n-button size="small" @click="focusAll">全景</n-button>
      <n-button size="small" :disabled="!canFocus" @click="focusSelection">聚焦</n-button>
    </div>

    <div class="viewport-toolbar__divider" />

    <div class="viewport-toolbar__group">
      <n-button size="small" :disabled="!hasSelection" @click="toggleVisible">显隐</n-button>
      <n-button size="small" :disabled="!hasSelection" @click="toggleLock">
        {{ project.selectedModel?.locked ? '解锁' : '锁定' }}
      </n-button>
      <n-button size="small" type="error" :disabled="!hasSelection" @click="removeSelection">
        删除
      </n-button>
    </div>
  </div>
</template>

<style scoped>
.viewport-toolbar {
  position: absolute;
  top: 10px;
  left: 50%;
  z-index: 20;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  background: rgba(24, 24, 28, 0.92);
  border: 1px solid #2b2b33;
  border-radius: 8px;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35);
  transform: translateX(-50%);
  backdrop-filter: blur(6px);
}

.viewport-toolbar__group {
  display: flex;
  align-items: center;
  gap: 4px;
}

.viewport-toolbar__divider {
  width: 1px;
  height: 20px;
  background: #2f2f38;
}
</style>