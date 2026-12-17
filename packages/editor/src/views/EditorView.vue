<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import TopBar from '@/components/TopBar.vue';
import SceneTreePanel from '@/components/SceneTreePanel.vue';
import AssetPanel from '@/components/AssetPanel.vue';
import Viewport from '@/components/Viewport.vue';
import ViewportToolbar from '@/components/ViewportToolbar.vue';
import DrawToolbar from '@/components/DrawToolbar.vue';
import InspectorPanel from '@/components/InspectorPanel.vue';
import StatusBar from '@/components/StatusBar.vue';
import { useProjectStore } from '@/stores/project';
import { useUiStore } from '@/stores/ui';
import { message } from '@/services/notify';
import { api, unwrap } from '@/services/desktop';

const route = useRoute();
const project = useProjectStore();
const ui = useUiStore();
const ready = ref(false);

const toolKeys: Record<string, 'select' | 'translate' | 'rotate' | 'scale'> = {
  q: 'select',
  w: 'translate',
  e: 'rotate',
  r: 'scale',
};

onMounted(async () => {
  const id = typeof route.query.id === 'string' ? route.query.id : null;
  if (id) {
    try {
      await project.openProject(id);
    } catch (error) {
      message.error((error as Error).message);
    }
  }
  try {
    project.setAssets(unwrap(await api.asset.list()));
  } catch (error) {
    message.warning((error as Error).message);
  }
  ready.value = true;
  window.addEventListener('keydown', onKeyDown);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeyDown);
});

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable
  );
}

function onKeyDown(event: KeyboardEvent) {
  if (isTypingTarget(event.target)) return;

  const key = event.key.toLowerCase();
  const ctrl = event.ctrlKey || event.metaKey;

  if (ctrl && key === 'z') {
    event.preventDefault();
    if (event.shiftKey) project.redo();
    else project.undo();
    return;
  }
  if (ctrl && key === 'y') {
    event.preventDefault();
    project.redo();
    return;
  }
  if (ctrl && key === 's') {
    event.preventDefault();
    void project.saveProject().then(() => message.success('已保存当前场景'));
    return;
  }
  if (key === 'delete' || key === 'backspace') {
    const model = project.selectedModel;
    if (!model) return;
    event.preventDefault();
    project.removeModel(model.id);
    return;
  }
  if (key === 'escape') {
    // 地形编辑中先退出编辑，保留地形选中，方便在属性面板里重新开启。
    if (project.terrainEditing) {
      project.setTerrainEditing(false);
      return;
    }
    project.setSelection(null);
    return;
  }
  if (key === 'f') {
    project.scene?.focus({ id: project.selectionId });
    return;
  }
  const tool = toolKeys[key];
  if (tool && !ctrl) {
    project.setTool(tool);
    ui.setStatus(`当前工具：${tool}`);
  }
}
</script>

<template>
  <div class="editor-root">
    <TopBar />
    <div class="editor-body">
      <aside class="editor-sidebar editor-sidebar--left">
        <SceneTreePanel />
      </aside>
      <div class="editor-center">
        <Viewport v-if="ready" />
        <ViewportToolbar />
        <DrawToolbar v-if="ready" />
      </div>
      <aside class="editor-sidebar editor-sidebar--right">
        <InspectorPanel />
      </aside>
    </div>
    <AssetPanel />
    <StatusBar />
  </div>
</template>

<style scoped>
.editor-root {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
}

.editor-body {
  display: flex;
  flex: 1;
  min-height: 0;
}

.editor-sidebar {
  display: flex;
  flex-direction: column;
  width: 264px;
  min-height: 0;
  background: #18181c;
}

.editor-sidebar--left {
  border-right: 1px solid #26262c;
}

.editor-sidebar--right {
  width: 292px;
  border-left: 1px solid #26262c;
}

.editor-center {
  position: relative;
  flex: 1;
  min-width: 0;
  min-height: 0;
}
</style>