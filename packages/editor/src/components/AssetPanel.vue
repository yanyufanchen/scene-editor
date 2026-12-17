<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { NButton, NEmpty, NModal, NTooltip } from 'naive-ui';
import {
  isPlotModelType,
  modelTypeDefinition,
  type AssetFolder,
  type AssetSummary,
  type BuiltinResourceConfig,
  type ModelType,
} from '@scene/shared';
import type { Label, Material } from '@scene/sdk/view';
import type { PlotDrawKind } from '@scene/sdk/editor';
import { useProjectStore } from '@/stores/project';
import { useUiStore } from '@/stores/ui';
import { setDragPayload } from '@/services/drag';
import { api, unwrap } from '@/services/desktop';
import { message } from '@/services/notify';
import { builtinThumbnailUrl } from '@/services/builtinThumbnails';
import {
  libraryGroupItems,
  libraryTabOf,
  libraryTabs as resolveLibraryTabs,
  resourceModelType,
  type LibraryItem,
} from '@/services/library';
import LabelPreview from './LabelPreview.vue';

const project = useProjectStore();
const ui = useUiStore();
const height = ref(196);
const importing = ref(false);
const assetFolders = ref<AssetFolder[]>([]);
const showLabelPreview = ref(false);
const previewLabel = shallowRef<Label | null>(null);

type Level1Key = 'library' | 'assets';

interface SubTab {
  key: string;
  label: string;
}

const ALL = 'all';

// 一级分类：资源库 / 资产库
const level1Tabs: { key: Level1Key; label: string }[] = [
  { key: 'library', label: '资源库' },
  { key: 'assets', label: '资产库' },
];

// 资源库二级分类：由 builtinResources.json 的 library 配置生成
const libraryTabConfigs = resolveLibraryTabs('panel');
const libraryTabs: SubTab[] = libraryTabConfigs.map((tab) => ({
  key: tab.key,
  label: tab.name,
}));

const level1 = ref<Level1Key>('library');
const libraryTab = ref<string>(libraryTabs[0]?.key ?? 'model');
const libraryLevel3 = ref(ALL);
const assetFolder = ref(ALL);

const activeLibraryTab = computed(() => libraryTabOf(libraryTabConfigs, libraryTab.value));

// 资源库三级分类：由当前页签的分组配置生成，「全部」聚合所有分组
const libraryLevel3Tabs = computed<SubTab[]>(() => {
  const tab = activeLibraryTab.value;
  if (!tab || tab.groups.length === 0) return [];
  return [
    { key: ALL, label: '全部' },
    ...tab.groups.map((group) => ({ key: group.key, label: group.name })),
  ];
});

// 资产库二级分类：文件夹分类
const assetFolderTabs = computed<SubTab[]>(() => [
  { key: ALL, label: '全部' },
  ...assetFolders.value.map((folder) => ({ key: folder.id, label: folder.name })),
]);

function selectLevel1(key: Level1Key) {
  level1.value = key;
}

function selectLibraryTab(key: string) {
  libraryTab.value = key;
  libraryLevel3.value = ALL;
}

const placeholderHint = computed(() => activeLibraryTab.value?.placeholder ?? '该分类暂无内容');

// 当前三级分类下的卡片：分组与卡片均来自 JSON 配置
const libraryItems = computed(() =>
  libraryGroupItems(activeLibraryTab.value, libraryLevel3.value),
);

const MIN_HEIGHT = 120;
const MAX_HEIGHT = 460;

const modelAssets = computed(() => project.assetIndex.filter((asset) => asset.kind === 'model'));

// 资产库：按文件夹分类的模型
const assetModels = computed(() => {
  if (assetFolder.value === ALL) return modelAssets.value;
  return modelAssets.value.filter((asset) => asset.folderId === assetFolder.value);
});

function materialSwatch(definition: { color?: string }): string {
  return definition.color ?? '#cccccc';
}

/** 通用卡片缩略图：模型 / 资源用三维缩略图，标签用 DOM 缩略图。 */
function libraryItemThumb(item: LibraryItem): string {
  return builtinThumbnailUrl(item.key);
}

/** 通用卡片提示文案：按卡片来源给出对应操作说明。 */
function libraryItemHint(item: LibraryItem): string {
  switch (item.kind) {
    case 'builtinModel':
      return item.model?.hint ?? '拖到场景中添加，双击添加到原点';
    case 'modelResource':
      return '拖到场景中添加，双击添加到原点';
    case 'material':
      return `${item.material?.category ?? ''} · 拖到模型上可实例化新材质`;
    case 'label':
      return '点击后在场景中放置，Esc 取消';
    default:
      return '点击后在地面依次打点，双击或回车完成，Esc 取消';
  }
}

/** 通用卡片缩略图样式：材质用底色，标签用主色描边。 */
function libraryItemStyle(item: LibraryItem): Record<string, string> {
  if (item.material) return { background: materialSwatch(item.material.definition) };
  if (item.label) return { borderColor: item.label.color };
  return {};
}

/** 通用卡片占位字符：标签用风格字形，其余用资源名称。 */
function libraryItemGlyph(item: LibraryItem): string {
  return item.label ? labelKindGlyph(item.label.kind) : item.name;
}

/** 通用卡片拖拽：按卡片来源复用已有的拖拽逻辑。 */
function onLibraryDragStart(event: DragEvent, item: LibraryItem) {
  if (item.kind === 'builtinModel' && item.modelType) {
    onBuiltinDragStart(event, item.modelType);
    return;
  }
  if (item.kind === 'modelResource' && item.resource) {
    const modelType = resourceModelType(item.resource);
    if (modelType) onBuiltinDragStart(event, modelType, item.resource.name, item.resource.id);
    return;
  }
  if (item.kind === 'material' && item.material) onMaterialDragStart(event, item.material);
}

/** 通用卡片点击：标绘 / 标签类进入放置模式。 */
function onLibraryClick(item: LibraryItem) {
  if (item.kind === 'label' && item.label) beginLabelPlacement(item.label);
  else if (item.kind === 'plotResource' && item.resource) beginPlotResource(item.resource);
}

/** 通用卡片双击：按卡片来源执行对应的添加动作。 */
function onLibraryAdd(item: LibraryItem) {
  if (item.kind === 'builtinModel' && item.modelType) addBuiltin(item.modelType);
  else if (item.kind === 'modelResource' && item.resource) addModelResource(item.resource);
  else if (item.kind === 'plotResource' && item.resource) beginPlotResource(item.resource);
  else if (item.kind === 'material' && item.material) addBuiltinMaterial(item.material);
  else if (item.kind === 'label' && item.label) beginLabelPlacement(item.label);
}

function thumbnailUri(asset: AssetSummary): string {
  return asset.thumbnail ? `asset://${asset.id}/${asset.thumbnail}` : asset.uri;
}

function onModelDragStart(event: DragEvent, asset: AssetSummary) {
  setDragPayload(event, { kind: 'asset-model', uri: asset.uri, name: asset.name });
}

function onMaterialDragStart(event: DragEvent, material: Material) {
  setDragPayload(event, {
    kind: 'asset-material',
    name: material.name,
    definition: material.definition,
  });
}

function onBuiltinDragStart(
  event: DragEvent,
  type: ModelType,
  name?: string,
  resourceId?: string,
) {
  setDragPayload(event, {
    kind: 'builtin-model',
    type,
    name: name ?? modelTypeDefinition(type).label,
    ...(resourceId ? { resourceId } : {}),
  });
}

function addModelResource(item: BuiltinResourceConfig) {
  const modelType = resourceModelType(item);
  if (!modelType) return;
  project.addModelFromResource(item.id);
}

function addAsset(asset: AssetSummary) {
  project.addModelFromAsset(asset);
}

function addBuiltin(type: ModelType) {
  project.addModelFromType(type);
}

function addBuiltinMaterial(material: Material) {
  project.addMaterial(material.definition, material.name);
  message.success(`已创建材质：${material.name}`);
}

function beginPlot(
  kind: ModelType,
  resourceId: string | null = null,
  label?: string,
  width?: number,
) {
  if (!isPlotModelType(kind)) return;
  ui.beginPlot(kind as PlotDrawKind, resourceId, {
    toolId: 'draw-' + kind,
    ...(width !== undefined ? { width } : {}),
  });
  ui.setStatus('在地面依次点击打点，双击或按回车完成，Esc 取消');
  message.info('已进入「' + (label ?? modelTypeDefinition(kind).label) + '」绘制模式');
}

/** 从资源 config 进入对应类型的绘制模式，并记录资源 id 以便创建时使用其配置。 */
function beginPlotResource(item: BuiltinResourceConfig) {
  const modelType = resourceModelType(item);
  if (!modelType) return;
  const width = typeof item.params.width === 'number' ? item.params.width : undefined;
  beginPlot(modelType, item.id, item.name, width);
}

function beginLabelPlacement(label: Label) {
  ui.beginLabelPlacement(label.toJSON());
  ui.setStatus('在场景中点击放置标签，Esc 取消');
}

function openLabelPreview(label: Label) {
  previewLabel.value = label;
  showLabelPreview.value = true;
}

function labelKindGlyph(kind: string): string {
  const glyphs: Record<string, string> = {
    icon: '◈',
    text: '题',
  };
  return glyphs[kind] ?? '签';
}

async function refreshAssets() {
  try {
    const [list, folders] = await Promise.all([api.asset.list(), api.asset.folderList()]);
    project.setAssets(unwrap(list));
    assetFolders.value = unwrap(folders);
  } catch (error) {
    message.warning((error as Error).message);
  }
}

async function importAssets(kind: 'model' | 'texture') {
  importing.value = true;
  try {
    const result = unwrap(await api.asset.importFiles({ kind }));
    await refreshAssets();
    if (result.assets.length > 0) message.success(`已导入 ${result.assets.length} 个资源`);
    result.skipped.forEach((item) => message.warning(`${item.name}：${item.reason}`));
  } catch (error) {
    message.warning((error as Error).message);
  } finally {
    importing.value = false;
  }
}

let resizing = false;
let startY = 0;
let startHeight = 0;

function onResizeStart(event: PointerEvent) {
  resizing = true;
  startY = event.clientY;
  startHeight = height.value;
  window.addEventListener('pointermove', onResizeMove);
  window.addEventListener('pointerup', onResizeEnd);
}

function onResizeMove(event: PointerEvent) {
  if (!resizing) return;
  const next = startHeight + (startY - event.clientY);
  height.value = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, next));
}

function onResizeEnd() {
  resizing = false;
  window.removeEventListener('pointermove', onResizeMove);
  window.removeEventListener('pointerup', onResizeEnd);
}

onMounted(() => {
  refreshAssets();
});
onBeforeUnmount(onResizeEnd);
</script>

<template>
  <section class="asset-panel" :style="{ height: `${height}px` }">
    <div class="asset-panel__resize" @pointerdown.prevent="onResizeStart" />

    <div class="asset-panel__head">
      <div class="asset-panel__tabs asset-panel__tabs--level1">
        <button
          v-for="item in level1Tabs"
          :key="item.key"
          type="button"
          class="asset-tab asset-tab--level1"
          :class="{ 'asset-tab--active': level1 === item.key }"
          @click="selectLevel1(item.key)"
        >
          {{ item.label }}
        </button>
      </div>
      <div v-if="level1 === 'assets'" class="asset-panel__actions">
        <n-button size="tiny" quaternary :loading="importing" @click="importAssets('model')">
          导入模型
        </n-button>
        <n-button size="tiny" quaternary :loading="importing" @click="importAssets('texture')">
          导入贴图
        </n-button>
        <n-button size="tiny" quaternary @click="refreshAssets">刷新</n-button>
      </div>
    </div>

    <!-- 资源库二级分类 -->
    <div v-if="level1 === 'library'" class="asset-panel__subbar">
      <button
        v-for="item in libraryTabs"
        :key="item.key"
        type="button"
        class="asset-subtab"
        :class="{ 'asset-subtab--active': libraryTab === item.key }"
        @click="selectLibraryTab(item.key)"
      >
        {{ item.label }}
      </button>
    </div>

    <!-- 资源库三级分类 -->
    <div
      v-if="level1 === 'library' && libraryLevel3Tabs.length > 0"
      class="asset-panel__subbar asset-panel__subbar--level3"
    >
      <button
        v-for="item in libraryLevel3Tabs"
        :key="item.key"
        type="button"
        class="asset-subtab asset-subtab--level3"
        :class="{ 'asset-subtab--active': libraryLevel3 === item.key }"
        @click="libraryLevel3 = item.key"
      >
        {{ item.label }}
      </button>
    </div>

    <!-- 资产库二级分类（文件夹） -->
    <div v-if="level1 === 'assets'" class="asset-panel__subbar">
      <button
        v-for="item in assetFolderTabs"
        :key="item.key"
        type="button"
        class="asset-subtab"
        :class="{ 'asset-subtab--active': assetFolder === item.key }"
        @click="assetFolder = item.key"
      >
        {{ item.label }}
      </button>
    </div>

    <div class="asset-panel__body">
      <template v-if="level1 === 'library'">
        <div class="asset-grid">
          <n-tooltip v-for="item in libraryItems" :key="item.key" trigger="hover" placement="top">
            <template #trigger>
              <div
                class="asset-card"
                :draggable="
                  item.kind === 'builtinModel' ||
                  item.kind === 'modelResource' ||
                  item.kind === 'material'
                "
                @dragstart="onLibraryDragStart($event, item)"
                @click="onLibraryClick(item)"
                @dblclick="onLibraryAdd(item)"
              >
                <div
                  class="asset-card__thumb"
                  :class="{
                    'asset-card__swatch': item.kind === 'material',
                    'asset-card__thumb--label': item.kind === 'label',
                  }"
                  :style="libraryItemStyle(item)"
                >
                  <img
                    v-if="libraryItemThumb(item)"
                    :src="libraryItemThumb(item)"
                    :alt="item.name"
                  />
                  <span v-else class="asset-card__placeholder">{{ libraryItemGlyph(item) }}</span>
                  <button
                    v-if="item.kind === 'label' && item.label"
                    class="asset-card__view"
                    title="查看标签"
                    @click.stop="openLabelPreview(item.label)"
                  >
                    查看
                  </button>
                </div>
                <span class="asset-card__name">{{ item.name }}</span>
              </div>
            </template>
            {{ libraryItemHint(item) }}
          </n-tooltip>
          <n-empty
            v-if="libraryItems.length === 0"
            class="asset-panel__empty asset-panel__placeholder"
            size="small"
            :description="placeholderHint"
          />
        </div>
      </template>

      <template v-else>
        <div class="asset-grid">
          <n-tooltip v-for="asset in assetModels" :key="asset.id" trigger="hover" placement="top">
            <template #trigger>
              <div
                class="asset-card"
                draggable="true"
                @dragstart="onModelDragStart($event, asset)"
                @dblclick="addAsset(asset)"
              >
                <div class="asset-card__thumb">
                  <img v-if="asset.thumbnail" :src="thumbnailUri(asset)" :alt="asset.name" />
                  <span v-else class="asset-card__placeholder">{{ asset.ext }}</span>
                </div>
                <span class="asset-card__name">{{ asset.name }}</span>
              </div>
            </template>
            拖到场景中添加，双击添加到原点
          </n-tooltip>
          <n-empty
            v-if="assetModels.length === 0"
            class="asset-panel__empty"
            size="small"
            description="该分类暂无模型，可在资源管理中上传"
          />
        </div>
      </template>
    </div>

    <n-modal
      v-model:show="showLabelPreview"
      preset="card"
      :title="previewLabel?.name ?? '标签预览'"
      style="width: 680px"
    >
      <label-preview v-if="showLabelPreview && previewLabel" :label="previewLabel" />
    </n-modal>
  </section>
</template>

<style scoped>
.asset-panel {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-height: 120px;
  padding: 6px 10px 10px;
  background: #16161a;
  border-top: 1px solid #26262c;
}

.asset-panel__resize {
  position: absolute;
  top: -3px;
  left: 0;
  width: 100%;
  height: 7px;
  cursor: ns-resize;
}

.asset-panel__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.asset-panel__tabs {
  display: flex;
  gap: 4px;
}

.asset-tab {
  padding: 3px 10px;
  font-family: inherit;
  font-size: 12px;
  color: #a9afb8;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 5px;
  cursor: pointer;
}

.asset-tab:hover {
  background: #202027;
}

.asset-tab--active {
  color: #e5e7eb;
  background: #23262d;
  border-color: #33333c;
}

.asset-panel__actions {
  display: flex;
  gap: 4px;
}

.asset-panel__subbar {
  display: flex;
  gap: 4px;
  padding: 2px;
  background: #141418;
  border: 1px solid #26262c;
  border-radius: 6px;
}

.asset-panel__subbar--level3 {
  margin-top: -2px;
  padding: 0;
  background: transparent;
  border-color: transparent;
}

.asset-subtab {
  padding: 2px 10px;
  font-family: inherit;
  font-size: 11px;
  color: #8f8f9a;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 4px;
  cursor: pointer;
}

.asset-subtab:hover {
  color: #d7dbe1;
}

.asset-subtab--active {
  color: #e5e7eb;
  background: #23262d;
  border-color: #33333c;
}

.asset-subtab--level3 {
  font-size: 10px;
  color: #6f747d;
}

.asset-subtab--level3.asset-subtab--active {
  color: #63e2b7;
  background: #1d2b27;
  border-color: #2b463e;
}

.asset-panel__body {
  flex: 1;
  min-height: 0;
  overflow: auto;
}

.asset-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-content: flex-start;
}

.asset-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 86px;
  padding: 6px;
  background: #1c1c22;
  border: 1px solid #2a2a32;
  border-radius: 6px;
  cursor: grab;
}

.asset-card:hover {
  border-color: #3a5c86;
  background: #20242c;
}

.asset-card__thumb {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 56px;
  overflow: hidden;
  background: #101014;
  border-radius: 4px;
}

.asset-card__thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.asset-card__thumb--label img {
  object-fit: contain;
}

.asset-card__view {
  position: absolute;
  top: 2px;
  right: 2px;
  padding: 1px 5px;
  font-size: 10px;
  line-height: 1.4;
  color: #cfe3ff;
  background: rgba(16, 22, 32, 0.82);
  border: 1px solid #3a5c86;
  border-radius: 3px;
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.15s ease;
}

.asset-card:hover .asset-card__view {
  opacity: 1;
}

.asset-card__placeholder {
  font-size: 10px;
  color: #7d838d;
  text-transform: uppercase;
}

.asset-card__swatch {
  border: 1px solid #33333c;
}

.asset-card__builtin {
  color: #a9afb8;
  font-size: 12px;
}

.asset-card__name {
  overflow: hidden;
  font-size: 11px;
  color: #d7dbe1;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.asset-panel__empty {
  width: 100%;
  padding: 18px 0;
}

.asset-panel__placeholder {
  padding: 32px 0;
}
</style>