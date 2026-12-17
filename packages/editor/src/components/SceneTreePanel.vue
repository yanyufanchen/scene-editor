<script setup lang="ts">
import { computed, ref } from 'vue';
import { NButton, NEmpty, NInput, NTooltip } from 'naive-ui';
import {
  TERRAIN_NODE_ID,
  TERRAIN_NODE_NAME,
  modelTypeDefinition,
  type SceneMaterial,
  type SceneModel,
} from '@scene/shared';
import { useProjectStore } from '@/stores/project';
import { setDragPayload } from '@/services/drag';

const project = useProjectStore();
const keyword = ref('');
const tab = ref<'models' | 'materials'>('models');

const terrain = computed(() => project.terrain);
const terrainLabel = computed(() =>
  terrain.value.plainRatio > 0 ? '平原地形' : '程序化地形',
);

const showTerrain = computed(() => {
  const text = keyword.value.trim().toLowerCase();
  if (!text) return true;
  return TERRAIN_NODE_NAME.includes(text) || terrainLabel.value.includes(text);
});

const filteredModels = computed(() => {
  const text = keyword.value.trim().toLowerCase();
  if (!text) return project.models;
  return project.models.filter((model) => model.name.toLowerCase().includes(text));
});

const filteredMaterials = computed(() => {
  const text = keyword.value.trim().toLowerCase();
  if (!text) return project.materials;
  return project.materials.filter((material) => material.name.toLowerCase().includes(text));
});

function selectModel(model: SceneModel) {
  project.setSelection(model.id);
}

function selectTerrain() {
  project.setSelection(TERRAIN_NODE_ID);
}

function toggleTerrain() {
  const enabled = !terrain.value.enabled;
  // 隐藏地形时同步结束编辑，避免指针还停在刷子模式却无处落笔。
  if (!enabled && project.terrainEditing) project.setTerrainEditing(false);
  project.updateTerrain({ enabled }, enabled ? '开启地形' : '关闭地形');
}

function toggleVisible(model: SceneModel) {
  project.updateModel(
    model.id,
    { visible: !model.visible },
    model.visible ? '隐藏模型' : '显示模型',
  );
}

function toggleLock(model: SceneModel) {
  project.updateModel(
    model.id,
    { locked: !model.locked },
    model.locked ? '解锁模型' : '锁定模型',
  );
}

function removeModel(model: SceneModel) {
  project.removeModel(model.id);
}

function selectMaterial(material: SceneMaterial) {
  const owner = project.models.find((model) => model.materialId === material.id);
  if (owner) project.setSelection(owner.id);
}

function removeMaterial(material: SceneMaterial) {
  project.removeMaterial(material.id);
}

function onMaterialDragStart(event: DragEvent, material: SceneMaterial) {
  setDragPayload(event, { kind: 'scene-material', id: material.id, name: material.name });
}

function usageOf(material: SceneMaterial): number {
  return project.materialUsage(material.id);
}

function activeMaterialId(model: SceneModel | null): string | null {
  return model?.materialId ?? null;
}
</script>

<template>
  <aside class="panel scene-panel">
    <div class="scene-panel__head">
      <span class="panel-title">{{ tab === 'models' ? '场景树' : '材质列表' }}</span>
      <span class="scene-panel__count">
        {{ tab === 'models' ? `${project.models.length + 1} 个元素` : `${project.materials.length} 个材质` }}
      </span>
    </div>

    <n-input v-model:value="keyword" size="small" placeholder="搜索模型或材质" clearable />

    <div class="scene-panel__tabs">
      <button
        type="button"
        class="scene-tab"
        :class="{ 'scene-tab--active': tab === 'models' }"
        @click="tab = 'models'"
      >
        场景树
        <span class="scene-tab__count">{{ project.models.length }}</span>
      </button>
      <button
        type="button"
        class="scene-tab"
        :class="{ 'scene-tab--active': tab === 'materials' }"
        @click="tab = 'materials'"
      >
        材质列表
        <span class="scene-tab__count">{{ project.materials.length }}</span>
      </button>
    </div>

    <div v-if="tab === 'models'" class="scene-panel__section scene-panel__section--models">
      <div class="scene-panel__root">
        <span class="scene-panel__dot" />
        <span class="scene-panel__root-name">{{ project.json.meta.name }}</span>
      </div>

      <div class="model-list">
        <div
          v-if="showTerrain"
          class="model-row model-row--terrain"
          :class="{ 'model-row--active': project.terrainSelected }"
          @click="selectTerrain"
        >
          <span class="model-row__type">地形</span>
          <span
            class="model-row__name"
            :class="{ 'model-row__name--hidden': !terrain.enabled }"
          >
            {{ terrainLabel }}（{{ terrain.size }} 米）
          </span>
          <n-tooltip trigger="hover" placement="top">
            <template #trigger>
              <button
                type="button"
                class="row-action"
                :class="{ 'row-action--on': !terrain.enabled }"
                @click.stop="toggleTerrain"
              >
                <svg v-if="terrain.enabled" class="row-action__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
                <svg v-else class="row-action__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                  <line x1="1" y1="1" x2="23" y2="23" />
                </svg>
              </button>
            </template>
            {{ terrain.enabled ? '隐藏地形' : '显示地形' }}
          </n-tooltip>
        </div>

        <div
          v-for="model in filteredModels"
          :key="model.id"
          class="model-row"
          :class="{ 'model-row--active': project.selectionId === model.id }"
          @click="selectModel(model)"
        >
          <span class="model-row__type">{{ modelTypeDefinition(model.type).label }}</span>
          <span class="model-row__name" :class="{ 'model-row__name--hidden': !model.visible }">
            {{ model.name }}
          </span>
          <n-tooltip trigger="hover" placement="top">
            <template #trigger>
              <button
                type="button"
                class="row-action"
                :class="{ 'row-action--on': !model.visible }"
                @click.stop="toggleVisible(model)"
              >
                <svg v-if="model.visible" class="row-action__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
                <svg v-else class="row-action__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                  <line x1="1" y1="1" x2="23" y2="23" />
                </svg>
              </button>
            </template>
            {{ model.visible ? '隐藏模型' : '显示模型' }}
          </n-tooltip>
          <n-tooltip trigger="hover" placement="top">
            <template #trigger>
              <button
                type="button"
                class="row-action"
                :class="{ 'row-action--warn': model.locked }"
                @click.stop="toggleLock(model)"
              >
                <svg v-if="model.locked" class="row-action__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
                <svg v-else class="row-action__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                  <path d="M7 11V7a5 5 0 0 1 9.9-1" />
                </svg>
              </button>
            </template>
            {{ model.locked ? '解锁模型' : '锁定模型' }}
          </n-tooltip>
          <n-tooltip trigger="hover" placement="top">
            <template #trigger>
              <button type="button" class="row-action row-action--danger" @click.stop="removeModel(model)">
                <svg class="row-action__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="3 6 5 6 21 6" />
                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                </svg>
              </button>
            </template>
            删除模型
          </n-tooltip>
        </div>

        <n-empty
          v-if="filteredModels.length === 0 && !showTerrain"
          size="small"
          description="暂无模型"
        />
      </div>
    </div>

    <div v-else class="scene-panel__section scene-panel__section--materials">
      <div class="scene-panel__hint">拖拽材质到模型可共用该材质</div>

      <div class="material-list">
        <div
          v-for="material in filteredMaterials"
          :key="material.id"
          class="material-row"
          :class="{
            'material-row--active': activeMaterialId(project.selectedModel) === material.id,
          }"
          draggable="true"
          @dragstart="onMaterialDragStart($event, material)"
          @click="selectMaterial(material)"
        >
          <span class="material-row__swatch" :style="{ background: material.color }" />
          <span class="material-row__name">{{ material.name }}</span>
          <span class="material-row__usage">{{ usageOf(material) }} 处</span>
          <n-tooltip trigger="hover" placement="top">
            <template #trigger>
              <button
                type="button"
                class="row-action row-action--danger"
                @click.stop="removeMaterial(material)"
              >
                <svg class="row-action__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="3 6 5 6 21 6" />
                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                </svg>
              </button>
            </template>
            删除材质
          </n-tooltip>
        </div>
        <n-empty v-if="filteredMaterials.length === 0" size="small" description="暂无材质" />
      </div>

      <div class="scene-panel__footer">
        <n-button size="tiny" quaternary @click="project.addMaterial({}, '新材质')">新增材质</n-button>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.scene-panel {
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow: hidden;
}

.scene-panel__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.scene-panel__head .panel-title {
  margin: 0;
}

.scene-panel__count {
  font-size: 11px;
  color: #7d838d;
}

.scene-panel__tabs {
  display: flex;
  gap: 4px;
  padding: 2px;
  background: #16161a;
  border: 1px solid #26262c;
  border-radius: 6px;
}

.scene-tab {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  flex: 1;
  padding: 4px 8px;
  font-family: inherit;
  font-size: 12px;
  color: #8f8f9a;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 4px;
  cursor: pointer;
}

.scene-tab:hover {
  color: #d7dbe1;
}

.scene-tab--active {
  color: #e5e7eb;
  background: #23262d;
  border-color: #33333c;
}

.scene-tab__count {
  font-size: 10px;
  color: #6f747d;
}

.scene-tab--active .scene-tab__count {
  color: #a9afb8;
}

.scene-panel__section {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-height: 0;
}

.scene-panel__section--models {
  flex: 1;
}

.scene-panel__section--materials {
  flex: 1;
}

.scene-panel__root {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 2px 4px;
  font-size: 12px;
  color: #a9afb8;
}

.scene-panel__dot {
  flex: 0 0 auto;
  width: 7px;
  height: 7px;
  background: #4dabf7;
  border-radius: 2px;
}

.scene-panel__root-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.scene-panel__divider {
  height: 1px;
  background: #26262c;
}

.scene-panel__hint {
  font-size: 11px;
  color: #6f747d;
}

.scene-panel__footer {
  display: flex;
  justify-content: flex-end;
  margin-top: auto;
}

.model-list,
.material-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-height: 60px;
  overflow: auto;
}

.model-list {
  flex: 1;
  min-height: 100px;
  padding-left: 10px;
  border-left: 1px solid #26262c;
  margin-left: 4px;
}

.material-list {
  flex: 1;
}

.model-row,
.material-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 3px 6px;
  border-radius: 5px;
  cursor: pointer;
}

.model-row:hover,
.material-row:hover {
  background: #202027;
}

.model-row--active,
.material-row--active {
  background: #1f2a3a;
  box-shadow: inset 0 0 0 1px #2f4b70;
}

.model-row__type {
  flex: 0 0 auto;
  font-size: 10px;
  color: #6f747d;
}

.model-row--terrain .model-row__type {
  color: #8fbf6b;
}

.model-row__name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: #d7dbe1;
}

.model-row__name--hidden {
  color: #6f747d;
  text-decoration: line-through;
}

.material-row__swatch {
  flex: 0 0 auto;
  width: 12px;
  height: 12px;
  border: 1px solid #33333c;
  border-radius: 3px;
}

.material-row__name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: #d7dbe1;
}

.material-row__usage {
  flex: 0 0 auto;
  font-size: 10px;
  color: #7d838d;
}

.row-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  width: 20px;
  height: 20px;
  padding: 0;
  font-family: inherit;
  color: #7d838d;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 4px;
  cursor: pointer;
}

.row-action:hover {
  color: #d7dbe1;
  background: #2a2a32;
}

.row-action__icon {
  width: 14px;
  height: 14px;
}

.row-action--on {
  color: #ffcf6b;
}

.row-action--warn {
  color: #ffcf6b;
}

.row-action--danger:hover {
  color: #ff7b7b;
  background: #2c1717;
}
</style>