<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue';
import {
  NButton,
  NEmpty,
  NInput,
  NModal,
  NPagination,
  NSelect,
  NSpin,
  NTag,
} from 'naive-ui';
import type {
  AssetFolder,
  AssetSummary,
  BuiltinResourceConfig,
  MaterialDefinition,
  ModelType,
} from '@scene/shared';
import { api, isDesktop, unwrap } from '@/services/desktop';
import { dialog, message } from '@/services/notify';
import { renderAssetThumbnail } from '@/services/modelViewer';
import { builtinThumbnailUrl } from '@/services/builtinThumbnails';
import { SUPPORTED_MODEL_EXTS, type Label } from '@scene/sdk/view';
import {
  builtinModelGroup,
  libraryGroupItems,
  libraryTabOf,
  libraryTabs as resolveLibraryTabs,
  resourceModelType,
  type LibraryItem,
} from '@/services/library';
import AssetViewer from './AssetViewer.vue';
import BuiltinModelPreview from './BuiltinModelPreview.vue';
import LabelPreview from './LabelPreview.vue';
import MaterialPreview from './MaterialPreview.vue';

type Level = 'library' | 'assets';

const PAGE_SIZE = 12;
const ALL = 'all';

// 资源库页签、三级分类与卡片全部来自 builtinResources.json 的 library 配置
const libraryTabConfigs = resolveLibraryTabs('manager');
const libraryTabs: { key: string; label: string }[] = libraryTabConfigs.map((tab) => ({
  key: tab.key,
  label: tab.name,
}));

const activeLevel = ref<Level>('library');
const libraryTab = ref<string>(libraryTabs[0]?.key ?? 'model');
const librarySubTab = ref<string>(ALL);

const assets = ref<AssetSummary[]>([]);
const folders = ref<AssetFolder[]>([]);
const loading = ref(false);
const currentPage = ref(1);
const selectedFolderId = ref<string | null>(null);

const showViewer = ref(false);
const previewAsset = ref<AssetSummary | null>(null);

const showLibraryPreview = ref(false);
const previewBuiltinModel = ref<{ type: ModelType; label: string; resourceId?: string } | null>(null);
const previewBuiltinMaterial = ref<{ name: string; definition: MaterialDefinition } | null>(null);
const previewBuiltinLabel = shallowRef<Label | null>(null);

const libraryPreviewTitle = computed(
  () =>
    previewBuiltinModel.value?.label ??
    previewBuiltinMaterial.value?.name ??
    previewBuiltinLabel.value?.name ??
    '预览',
);

const showRename = ref(false);
const renameAsset = ref<AssetSummary | null>(null);
const renameValue = ref('');
const renameFolderId = ref<string>('');

const showUpload = ref(false);
const uploadPicked = ref<{ path: string; name: string; ext: string; size: number } | null>(null);
const uploadName = ref('');
const uploadFolderId = ref<string>('');

const showFolderCreate = ref(false);
const folderName = ref('');

const showFolderEdit = ref(false);
const folderEditTarget = ref<AssetFolder | null>(null);
const folderEditName = ref('');

const uploading = ref(false);
const generatingThumbnails = ref(false);

const modelAssets = computed(() => assets.value.filter((item) => item.kind === 'model'));

const activeLibraryTab = computed(() => libraryTabOf(libraryTabConfigs, libraryTab.value));

// 资源库三级分类：由当前页签的分组配置生成，「全部」聚合所有分组
const librarySubTabs = computed<{ key: string; label: string }[]>(() => {
  const tab = activeLibraryTab.value;
  if (!tab || tab.groups.length === 0) return [];
  return [
    { key: ALL, label: '全部' },
    ...tab.groups.map((group) => ({ key: group.key, label: group.name })),
  ];
});

// 当前三级分类下的卡片：分组与卡片均来自 JSON 配置
const libraryItems = computed(() =>
  libraryGroupItems(activeLibraryTab.value, librarySubTab.value),
);

const placeholderHint = computed(() => activeLibraryTab.value?.placeholder ?? '该分类暂无内容');

// 标绘卡片的占位字形（标签按风格区分）
function labelKindGlyph(kind: string): string {
  const glyphs: Record<string, string> = {
    icon: '◈',
    text: '题',
  };
  return glyphs[kind] ?? '签';
}

/** 通用卡片缩略图：标签用 DOM 缩略图，其余用三维缩略图。 */
function libraryItemThumb(item: LibraryItem): string {
  return builtinThumbnailUrl(item.key);
}

/** 通用卡片缩略图样式：材质用球面渐变，标签用主色，其余取资源配置色。 */
function libraryItemStyle(item: LibraryItem): Record<string, string> {
  if (item.material) return materialSwatch(item.material.definition);
  if (item.label) return { background: item.label.color };
  const color = item.resource?.params.color;
  return { background: typeof color === 'string' ? color : '#cdd3da' };
}

/** 通用卡片占位字符：标签用风格字形，其余用资源名称。 */
function libraryItemGlyph(item: LibraryItem): string {
  return item.label ? labelKindGlyph(item.label.kind) : item.name;
}

/** 通用卡片分类标签：按卡片来源取所属分类。 */
function libraryItemTag(item: LibraryItem): string {
  if (item.kind === 'builtinModel' && item.modelType) return builtinModelGroup(item.modelType);
  if (item.kind === 'material' && item.material) return item.material.category;
  if (item.kind === 'label') return '标签';
  return item.resource?.category ?? '标绘';
}

/** 通用卡片摘要文案：按卡片来源取关键信息。 */
function libraryItemMeta(item: LibraryItem): string {
  if (item.kind === 'builtinModel') return item.model?.hint ?? '内置模型';
  if (item.kind === 'material' && item.material) {
    return item.material.definition.type.replace('Material', '');
  }
  if (item.kind === 'label') return 'CSS2D 覆盖层';
  if (item.kind === 'modelResource' && item.resource) {
    const floors = item.resource.params.floors;
    if (typeof floors === 'number') return `参数化建筑 · ${floors} 层`;
    return item.resource.category === '植被' ? '程序化植被' : '参数化模型';
  }
  return item.resource?.nodeTexture ?? '外部贴图';
}

/** 通用卡片点击：按卡片来源打开对应的预览弹窗。 */
function openLibraryPreview(item: LibraryItem): void {
  if (item.kind === 'builtinModel' && item.modelType && item.model) {
    openBuiltinModelPreview({ type: item.modelType, label: item.model.label });
  } else if (item.kind === 'modelResource' && item.resource) {
    openModelResourcePreview(item.resource);
  } else if (item.kind === 'plotResource' && item.resource) {
    openPlotPreview(item.resource);
  } else if (item.kind === 'material' && item.material) {
    openBuiltinMaterialPreview(item.material);
  } else if (item.kind === 'label' && item.label) {
    openBuiltinLabelPreview(item.label);
  }
}

// 资源库二级分类下的资源数量：直接统计分组卡片数量
function librarySubCount(key: string): number {
  return libraryGroupItems(activeLibraryTab.value, key).length;
}

const folderOptions = computed(() => [
  { label: '未分类', value: '' },
  ...folders.value.map((item) => ({ label: item.name, value: item.id })),
]);

const currentAssets = computed(() => {
  const folderId = selectedFolderId.value;
  if (folderId === null) return modelAssets.value;
  return modelAssets.value.filter((item) => item.folderId === folderId);
});

const totalPages = computed(() => Math.max(1, Math.ceil(currentAssets.value.length / PAGE_SIZE)));

const pagedAssets = computed(() => {
  const start = (currentPage.value - 1) * PAGE_SIZE;
  return currentAssets.value.slice(start, start + PAGE_SIZE);
});

const currentFolderName = computed(() => {
  if (selectedFolderId.value === null) return '全部';
  return folders.value.find((item) => item.id === selectedFolderId.value)?.name ?? '分类';
});

function folderCount(folderId: string): number {
  return modelAssets.value.filter((item) => item.folderId === folderId).length;
}

function materialSwatch(definition: MaterialDefinition): Record<string, string> {
  const color = definition.color ?? '#b9c6da';
  return {
    background: `radial-gradient(circle at 32% 26%, #ffffff 0%, ${color} 42%, #0b0b0e 100%)`,
    boxShadow: `0 0 22px ${color}55`,
  };
}

watch([activeLevel, libraryTab], () => {
  currentPage.value = 1;
  librarySubTab.value = ALL;
});

function selectFolder(folderId: string | null): void {
  selectedFolderId.value = folderId;
  currentPage.value = 1;
}

async function refresh(): Promise<void> {
  if (!isDesktop) return;
  loading.value = true;
  try {
    const [list, folderList] = await Promise.all([api.asset.list(), api.asset.folderList()]);
    assets.value = unwrap(list);
    folders.value = unwrap(folderList);
    if (currentPage.value > totalPages.value) currentPage.value = totalPages.value;
  } catch (error) {
    message.error((error as Error).message);
  } finally {
    loading.value = false;
  }
  void ensureThumbnails();
}

async function ensureThumbnails(): Promise<void> {
  if (!isDesktop || generatingThumbnails.value) return;
  const pending = assets.value.filter(
    (item) => item.kind === 'model' && !item.thumbnail && SUPPORTED_MODEL_EXTS.includes(item.ext.toLowerCase()),
  );
  if (pending.length === 0) return;

  generatingThumbnails.value = true;
  try {
    for (const asset of pending) {
      try {
        const dataUrl = await renderAssetThumbnail(asset);
        const updated = unwrap(await api.asset.thumbnail({ id: asset.id, dataUrl }));
        const index = assets.value.findIndex((item) => item.id === updated.id);
        if (index >= 0) assets.value[index] = updated;
      } catch {
        // 单个模型缩略图生成失败不影响其他资产
      }
    }
  } finally {
    generatingThumbnails.value = false;
  }
}

function openUpload(): void {
  uploadPicked.value = null;
  uploadName.value = '';
  uploadFolderId.value = selectedFolderId.value ?? '';
  showUpload.value = true;
}

async function pickModelFile(): Promise<void> {
  try {
    const picked = unwrap(await api.asset.pick({ kind: 'model', multiple: false }));
    const file = picked[0];
    if (!file) return;
    uploadPicked.value = file;
    uploadName.value = file.name.replace(/\.[^.]+$/, '');
  } catch (error) {
    message.error((error as Error).message);
  }
}

async function submitUpload(): Promise<void> {
  if (!uploadPicked.value) {
    message.warning('请先选择模型文件');
    return;
  }
  const name = uploadName.value.trim();
  if (!name) {
    message.warning('请输入模型名称');
    return;
  }
  uploading.value = true;
  try {
    const result = unwrap(
      await api.asset.importFiles({
        kind: 'model',
        name,
        folderId: uploadFolderId.value || null,
        paths: [uploadPicked.value.path],
      }),
    );
    if (result.assets.length === 0) {
      message.warning(result.skipped[0]?.reason ?? '未导入模型');
      return;
    }
    message.success(`已新增模型：${result.assets[0].name}`);
    showUpload.value = false;
    await refresh();
  } catch (error) {
    message.error((error as Error).message);
  } finally {
    uploading.value = false;
  }
}

function openFolderCreate(): void {
  folderName.value = '';
  showFolderCreate.value = true;
}

async function submitFolderCreate(): Promise<void> {
  const name = folderName.value.trim();
  if (!name) {
    message.warning('请输入分类名称');
    return;
  }
  try {
    unwrap(await api.asset.folderCreate({ name }));
    message.success('分类已创建');
    showFolderCreate.value = false;
    await refresh();
  } catch (error) {
    message.error((error as Error).message);
  }
}

function openFolderEdit(folder: AssetFolder): void {
  folderEditTarget.value = folder;
  folderEditName.value = folder.name;
  showFolderEdit.value = true;
}

async function submitFolderEdit(): Promise<void> {
  if (!folderEditTarget.value) return;
  const name = folderEditName.value.trim();
  if (!name) {
    message.warning('请输入分类名称');
    return;
  }
  try {
    unwrap(await api.asset.folderUpdate({ id: folderEditTarget.value.id, name }));
    message.success('分类已更新');
    showFolderEdit.value = false;
    await refresh();
  } catch (error) {
    message.error((error as Error).message);
  }
}

function removeFolder(folder: AssetFolder): void {
  const count = folderCount(folder.id);
  dialog.warning({
    title: '删除分类',
    content: `确定删除分类「${folder.name}」吗？${
      count > 0 ? `该分类下 ${count} 个模型将变为未分类。` : ''
    }`,
    positiveText: '删除',
    negativeText: '取消',
    onPositiveClick: async () => {
      try {
        unwrap(await api.asset.folderDelete(folder.id));
        message.success('分类已删除');
        if (selectedFolderId.value === folder.id) selectedFolderId.value = null;
        await refresh();
      } catch (error) {
        message.error((error as Error).message);
      }
    },
  });
}

function openRename(asset: AssetSummary): void {
  renameAsset.value = asset;
  renameValue.value = asset.name;
  renameFolderId.value = asset.folderId ?? '';
  showRename.value = true;
}

async function submitRename(): Promise<void> {
  if (!renameAsset.value) return;
  const name = renameValue.value.trim();
  if (!name) {
    message.warning('请输入模型名称');
    return;
  }
  try {
    unwrap(
      await api.asset.update({
        id: renameAsset.value.id,
        name,
        folderId: renameFolderId.value || null,
      }),
    );
    message.success('模型信息已更新');
    showRename.value = false;
    await refresh();
  } catch (error) {
    message.error((error as Error).message);
  }
}

function canPreview(asset: AssetSummary): boolean {
  return SUPPORTED_MODEL_EXTS.includes(asset.ext.toLowerCase());
}

function thumbnailUri(asset: AssetSummary): string {
  return asset.thumbnail ? `asset://${asset.id}/${asset.thumbnail}` : asset.uri;
}

function openPreview(asset: AssetSummary): void {
  if (!canPreview(asset)) {
    message.info(`暂不支持 ${asset.ext} 的在线预览`);
    return;
  }
  previewAsset.value = asset;
  showViewer.value = true;
}

function openBuiltinModelPreview(item: { type: ModelType; label: string }): void {
  previewBuiltinMaterial.value = null;
  previewBuiltinLabel.value = null;
  previewBuiltinModel.value = { type: item.type, label: item.label };
  showLibraryPreview.value = true;
}

/** 打开资源 config 驱动的模型预览：config 决定模型尺寸、配色等参数。 */
function openModelResourcePreview(item: BuiltinResourceConfig): void {
  const modelType = resourceModelType(item);
  if (!modelType) return;
  previewBuiltinMaterial.value = null;
  previewBuiltinLabel.value = null;
  previewBuiltinModel.value = { type: modelType, label: item.name, resourceId: item.id };
  showLibraryPreview.value = true;
}

/** 打开标绘资源预览：资源 config 决定预览所用的模型类型、名称与贴图配置。 */
function openPlotPreview(item: BuiltinResourceConfig): void {
  const modelType = resourceModelType(item);
  if (!modelType) return;
  previewBuiltinMaterial.value = null;
  previewBuiltinLabel.value = null;
  previewBuiltinModel.value = { type: modelType, label: item.name, resourceId: item.id };
  showLibraryPreview.value = true;
}

function openBuiltinMaterialPreview(item: { name: string; definition: MaterialDefinition }): void {
  previewBuiltinModel.value = null;
  previewBuiltinLabel.value = null;
  previewBuiltinMaterial.value = { name: item.name, definition: item.definition };
  showLibraryPreview.value = true;
}

function openBuiltinLabelPreview(label: Label): void {
  previewBuiltinModel.value = null;
  previewBuiltinMaterial.value = null;
  previewBuiltinLabel.value = label;
  showLibraryPreview.value = true;
}

async function revealAsset(asset: AssetSummary): Promise<void> {
  try {
    unwrap(await api.asset.reveal(asset.id));
  } catch (error) {
    message.error((error as Error).message);
  }
}

function removeAsset(asset: AssetSummary): void {
  dialog.warning({
    title: '删除模型',
    content: `确定删除模型「${asset.name}」吗？资源目录中的文件会一并删除。`,
    positiveText: '删除',
    negativeText: '取消',
    onPositiveClick: async () => {
      try {
        unwrap(await api.asset.delete(asset.id));
        message.success('已删除模型');
        await refresh();
      } catch (error) {
        message.error((error as Error).message);
      }
    },
  });
}

function formatSize(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

onMounted(() => {
  refresh();
});
</script>

<template>
  <div class="asset-manager">
    <div class="asset-manager__header">
      <h2 class="asset-manager__title">资源管理</h2>
      <p class="asset-manager__subtitle">
        资源库为内置资源，资产库为本地导入的模型资源
      </p>
    </div>

    <div class="asset-tabs" role="tablist">
      <button
        type="button"
        class="asset-tab"
        :class="{ 'asset-tab--active': activeLevel === 'library' }"
        role="tab"
        :aria-selected="activeLevel === 'library'"
        @click="activeLevel = 'library'"
      >
        <span class="asset-tab__label">资源库</span>
      </button>
      <button
        type="button"
        class="asset-tab"
        :class="{ 'asset-tab--active': activeLevel === 'assets' }"
        role="tab"
        :aria-selected="activeLevel === 'assets'"
        @click="activeLevel = 'assets'"
      >
        <span class="asset-tab__label">资产库</span>
        <span class="asset-tab__count">{{ modelAssets.length }}</span>
      </button>
    </div>

    <template v-if="activeLevel === 'library'">
      <div class="asset-tabs asset-tabs--sub" role="tablist">
        <button
          v-for="tab in libraryTabs"
          :key="tab.key"
          type="button"
          class="asset-tab asset-tab--sub"
          :class="{ 'asset-tab--active': libraryTab === tab.key }"
          role="tab"
          :aria-selected="libraryTab === tab.key"
          @click="libraryTab = tab.key"
        >
          <span class="asset-tab__label">{{ tab.label }}</span>
        </button>
      </div>

      <div class="asset-manager__assets">
        <aside v-if="librarySubTabs.length > 0" class="asset-folders">
          <div class="asset-folders__head">
            <span class="asset-folders__title">分类</span>
          </div>
          <div class="asset-folders__list">
            <button
              v-for="tab in librarySubTabs"
              :key="tab.key"
              type="button"
              class="asset-folder"
              :class="{ 'asset-folder--active': librarySubTab === tab.key }"
              @click="librarySubTab = tab.key"
            >
              <span class="asset-folder__name">{{ tab.label }}</span>
              <span class="asset-folder__count">{{ librarySubCount(tab.key) }}</span>
            </button>
          </div>
        </aside>

        <div class="asset-manager__panel asset-manager__panel--assets">
          <div class="asset-manager__panel-head">
            <span class="asset-manager__panel-title">
              {{ libraryTabs.find((item) => item.key === libraryTab)?.label }}列表
            </span>
            <span class="asset-manager__panel-hint">内置资源，只读展示</span>
          </div>

          <div class="asset-grid">
            <div
              v-for="item in libraryItems"
              :key="item.key"
              class="asset-card asset-card--builtin asset-card--previewable"
              @click="openLibraryPreview(item)"
            >
              <div class="asset-card__thumb asset-card__thumb--builtin asset-card__thumb--preview">
                <img
                  v-if="libraryItemThumb(item)"
                  class="asset-card__thumb-img"
                  :src="libraryItemThumb(item)"
                  :alt="item.name"
                />
                <div
                  v-else
                  class="asset-card__swatch"
                  :class="{ 'asset-card__sphere': item.kind === 'material' }"
                  :style="libraryItemStyle(item)"
                >
                  <span v-if="item.kind === 'label'" class="asset-card__glyph">
                    {{ libraryItemGlyph(item) }}
                  </span>
                </div>
                <div class="asset-card__overlay">预览</div>
              </div>
              <div class="asset-card__info">
                <div class="asset-card__name" :title="item.name">{{ item.name }}</div>
                <div class="asset-card__meta">
                  <n-tag size="tiny" :bordered="false">{{ libraryItemTag(item) }}</n-tag>
                  <span class="asset-card__hint">{{ libraryItemMeta(item) }}</span>
                </div>
              </div>
            </div>
          </div>
          <n-empty
            v-if="libraryItems.length === 0"
            class="asset-manager__empty"
            :description="placeholderHint"
          />
        </div>
      </div>
    </template>

    <template v-else>
      <div class="asset-manager__assets">
        <aside class="asset-folders">
          <div class="asset-folders__head">
            <span class="asset-folders__title">分类</span>
            <n-button size="tiny" :disabled="!isDesktop" @click="openFolderCreate">新建分类</n-button>
          </div>
          <div class="asset-folders__list">
            <button
              type="button"
              class="asset-folder"
              :class="{ 'asset-folder--active': selectedFolderId === null }"
              @click="selectFolder(null)"
            >
              <span class="asset-folder__name">全部</span>
              <span class="asset-folder__count">{{ modelAssets.length }}</span>
            </button>
            <div
              v-for="folder in folders"
              :key="folder.id"
              class="asset-folder-row"
            >
              <button
                type="button"
                class="asset-folder"
                :class="{ 'asset-folder--active': selectedFolderId === folder.id }"
                @click="selectFolder(folder.id)"
              >
                <span class="asset-folder__name" :title="folder.name">{{ folder.name }}</span>
                <span class="asset-folder__count">{{ folderCount(folder.id) }}</span>
              </button>
              <div class="asset-folder__ops">
                <n-button size="tiny" quaternary @click="openFolderEdit(folder)">改</n-button>
                <n-button size="tiny" quaternary type="error" @click="removeFolder(folder)">删</n-button>
              </div>
            </div>
          </div>
        </aside>

        <div class="asset-manager__panel asset-manager__panel--assets">
          <div class="asset-manager__panel-head">
            <span class="asset-manager__panel-title">{{ currentFolderName }}</span>
            <n-button
              type="primary"
              size="small"
              :disabled="!isDesktop"
              :loading="uploading"
              @click="openUpload"
            >
              上传模型
            </n-button>
          </div>

          <n-empty
            v-if="!isDesktop"
            class="asset-manager__empty"
            description="浏览器环境暂不支持资产管理，请在桌面端使用"
          />
          <div v-else-if="loading" class="asset-manager__loading">
            <n-spin size="small" />
          </div>
          <n-empty
            v-else-if="currentAssets.length === 0"
            class="asset-manager__empty"
            description="暂无模型，点击右上角上传模型"
          />
          <template v-else>
            <div class="asset-grid">
              <div v-for="asset in pagedAssets" :key="asset.id" class="asset-card">
                <div
                  class="asset-card__thumb"
                  :class="{ 'asset-card__thumb--preview': canPreview(asset) }"
                  @click="openPreview(asset)"
                >
                  <img
                    v-if="asset.thumbnail"
                    class="asset-card__image"
                    :src="thumbnailUri(asset)"
                    alt=""
                  />
                  <div v-else class="asset-card__ext">
                    {{ asset.ext.replace('.', '').toUpperCase() }}
                  </div>
                  <div v-if="canPreview(asset)" class="asset-card__overlay">预览</div>
                </div>

                <div class="asset-card__info">
                  <div class="asset-card__name" :title="asset.name">{{ asset.name }}</div>
                  <div class="asset-card__meta">
                    <n-tag size="tiny" :bordered="false">模型</n-tag>
                    <span>{{ formatSize(asset.size) }}</span>
                  </div>
                </div>

                <div class="asset-card__actions">
                  <n-button size="tiny" @click="openRename(asset)">编辑</n-button>
                  <n-button size="tiny" quaternary @click="revealAsset(asset)">定位</n-button>
                  <n-button size="tiny" type="error" quaternary @click="removeAsset(asset)">
                    删除
                  </n-button>
                </div>
              </div>
            </div>

            <div v-if="totalPages > 1" class="asset-manager__pagination">
              <n-pagination
                v-model:page="currentPage"
                :page-count="totalPages"
                :page-slot="7"
                size="small"
              />
            </div>
          </template>
        </div>
      </div>
    </template>

    <n-modal
      v-model:show="showViewer"
      preset="card"
      title="模型预览"
      style="width: 860px"
    >
      <asset-viewer v-if="showViewer && previewAsset" :asset="previewAsset" />
    </n-modal>

    <n-modal
      v-model:show="showLibraryPreview"
      preset="card"
      :title="libraryPreviewTitle"
      style="width: 760px"
    >
      <builtin-model-preview
        v-if="showLibraryPreview && previewBuiltinModel"
        :type="previewBuiltinModel.type"
        :resource-id="previewBuiltinModel.resourceId"
      />
      <material-preview
        v-else-if="showLibraryPreview && previewBuiltinMaterial"
        :definition="previewBuiltinMaterial.definition"
      />
      <label-preview
        v-else-if="showLibraryPreview && previewBuiltinLabel"
        :label="previewBuiltinLabel"
      />
    </n-modal>

    <n-modal
      v-model:show="showUpload"
      preset="card"
      title="新增模型"
      style="width: 460px"
      :mask-closable="false"
    >
      <div class="asset-manager__form">
        <div class="asset-manager__form-item">
          <span class="asset-manager__form-label">模型文件</span>
          <div class="asset-manager__file">
            <n-button size="small" :disabled="!isDesktop" @click="pickModelFile">选择模型</n-button>
            <span v-if="uploadPicked" class="asset-manager__file-name" :title="uploadPicked.name">
              {{ uploadPicked.name }}
            </span>
            <span v-else class="asset-manager__file-hint">未选择文件</span>
          </div>
        </div>

        <div class="asset-manager__form-item">
          <span class="asset-manager__form-label">名称</span>
          <n-input
            v-model:value="uploadName"
            placeholder="选择模型后自动填充，可修改"
            @keyup.enter="submitUpload"
          />
        </div>

        <div class="asset-manager__form-item">
          <span class="asset-manager__form-label">分类</span>
          <n-select v-model:value="uploadFolderId" :options="folderOptions" />
        </div>
      </div>
      <template #footer>
        <div class="asset-manager__modal-footer">
          <n-button size="small" @click="showUpload = false">取消</n-button>
          <n-button size="small" type="primary" :loading="uploading" @click="submitUpload">新增</n-button>
        </div>
      </template>
    </n-modal>

    <n-modal
      v-model:show="showRename"
      preset="card"
      title="编辑模型"
      style="width: 460px"
      :mask-closable="false"
    >
      <div class="asset-manager__form">
        <div class="asset-manager__form-item">
          <span class="asset-manager__form-label">名称</span>
          <n-input v-model:value="renameValue" placeholder="请输入模型名称" @keyup.enter="submitRename" />
        </div>

        <div class="asset-manager__form-item">
          <span class="asset-manager__form-label">分类</span>
          <n-select v-model:value="renameFolderId" :options="folderOptions" />
        </div>
      </div>
      <template #footer>
        <div class="asset-manager__modal-footer">
          <n-button size="small" @click="showRename = false">取消</n-button>
          <n-button size="small" type="primary" @click="submitRename">保存</n-button>
        </div>
      </template>
    </n-modal>

    <n-modal
      v-model:show="showFolderCreate"
      preset="card"
      title="新建分类"
      style="width: 420px"
      :mask-closable="false"
    >
      <div class="asset-manager__modal">
        <n-input v-model:value="folderName" placeholder="请输入分类名称" @keyup.enter="submitFolderCreate" />
      </div>
      <template #footer>
        <div class="asset-manager__modal-footer">
          <n-button size="small" @click="showFolderCreate = false">取消</n-button>
          <n-button size="small" type="primary" @click="submitFolderCreate">创建</n-button>
        </div>
      </template>
    </n-modal>

    <n-modal
      v-model:show="showFolderEdit"
      preset="card"
      title="编辑分类"
      style="width: 420px"
      :mask-closable="false"
    >
      <div class="asset-manager__modal">
        <n-input v-model:value="folderEditName" placeholder="请输入分类名称" @keyup.enter="submitFolderEdit" />
      </div>
      <template #footer>
        <div class="asset-manager__modal-footer">
          <n-button size="small" @click="showFolderEdit = false">取消</n-button>
          <n-button size="small" type="primary" @click="submitFolderEdit">保存</n-button>
        </div>
      </template>
    </n-modal>
  </div>
</template>

<style scoped>
.asset-manager {
  display: flex;
  flex-direction: column;
}

.asset-manager__header {
  margin-bottom: 4px;
}

.asset-manager__title {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
}

.asset-manager__subtitle {
  margin: 6px 0 0;
  font-size: 12px;
  color: #7d838d;
}

.asset-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-bottom: 16px;
  border-bottom: 1px solid #26262c;
}

.asset-tabs--sub {
  margin-bottom: 14px;
}

.asset-tab {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 14px 10px;
  margin-bottom: -1px;
  font-family: inherit;
  font-size: 13px;
  color: #9aa0aa;
  background: transparent;
  border: none;
  border-bottom: 2px solid transparent;
  cursor: pointer;
  transition: color 0.15s ease, border-color 0.15s ease;
}

.asset-tab--sub {
  padding: 6px 12px 8px;
  font-size: 12px;
}

.asset-tab:hover {
  color: #d5d9e0;
}

.asset-tab--active {
  color: #63e2b7;
  border-bottom-color: #63e2b7;
}

.asset-tab__label {
  font-weight: 600;
}

.asset-tab__count {
  min-width: 20px;
  padding: 0 6px;
  font-size: 11px;
  line-height: 16px;
  text-align: center;
  color: #7d838d;
  background: #26262c;
  border-radius: 8px;
}

.asset-tab--active .asset-tab__count {
  color: #101014;
  background: #63e2b7;
}

.asset-manager__assets {
  display: flex;
  gap: 12px;
  align-items: flex-start;
}

.asset-folders {
  flex: 0 0 180px;
  padding: 10px;
  background: #191919;
  border: 1px solid #26262c;
  border-radius: 12px;
}

.asset-folders__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}

.asset-folders__title {
  font-size: 13px;
  font-weight: 600;
  color: #d5d9e0;
}

.asset-folders__list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.asset-folder {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  font-family: inherit;
  font-size: 12px;
  color: #9aa0aa;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 8px;
  cursor: pointer;
  text-align: left;
  transition: color 0.15s ease, background 0.15s ease;
}

.asset-folder:hover {
  color: #d5d9e0;
  background: #202027;
}

.asset-folder--active {
  color: #63e2b7;
  background: #1d2b27;
}

.asset-folder__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.asset-folder__count {
  flex: 0 0 auto;
  min-width: 20px;
  padding: 0 6px;
  font-size: 11px;
  line-height: 16px;
  text-align: center;
  color: #7d838d;
  background: #26262c;
  border-radius: 8px;
}

.asset-folder-row {
  display: flex;
  align-items: center;
  gap: 2px;
}

.asset-folder-row .asset-folder {
  flex: 1;
  min-width: 0;
}

.asset-folder__ops {
  display: none;
  flex: 0 0 auto;
  gap: 2px;
}

.asset-folder-row:hover .asset-folder__ops {
  display: flex;
}

.asset-manager__panel {
  display: flex;
  flex-direction: column;
  flex: 1;
  padding: 14px;
  background: #191919;
  border: 1px solid #26262c;
  border-radius: 12px;
}

.asset-manager__panel--assets {
  min-width: 0;
}

.asset-manager__panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 14px;
}

.asset-manager__panel-title {
  font-size: 13px;
  font-weight: 600;
  color: #d5d9e0;
}

.asset-manager__panel-hint {
  font-size: 11px;
  color: #6f747d;
}

.asset-manager__empty {
  padding: 64px 0;
}

.asset-manager__loading {
  display: flex;
  justify-content: center;
  padding: 64px 0;
}

.asset-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(168px, 1fr));
  gap: 14px;
}

.asset-manager__pagination {
  display: flex;
  justify-content: center;
  padding: 20px 0 4px;
}

.asset-card {
  display: flex;
  flex-direction: column;
  padding: 10px;
  background: #1b1b20;
  border: 1px solid #26262c;
  border-radius: 10px;
  transition: border-color 0.15s ease, transform 0.15s ease, box-shadow 0.15s ease;
}

.asset-card:hover {
  border-color: #3d5afe;
  transform: translateY(-2px);
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.35);
}

.asset-card--builtin:hover {
  border-color: #33333c;
  transform: none;
  box-shadow: none;
}

.asset-card--previewable {
  cursor: pointer;
}

.asset-card__thumb {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 112px;
  overflow: hidden;
  background: #141418;
  border-radius: 8px;
}

.asset-card__thumb--preview {
  cursor: pointer;
}

.asset-card__image,
.asset-card__thumb-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.asset-card__swatch {
  width: 56px;
  height: 56px;
  border: 1px solid #33333c;
  border-radius: 10px;
}

.asset-card__glyph {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  font-size: 20px;
  color: #ffffff;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.5);
}

.asset-card__sphere {
  width: 72px;
  height: 72px;
  border-radius: 50%;
}

.asset-card__ext {
  font-size: 18px;
  font-weight: 600;
  letter-spacing: 0.08em;
  color: #8f8f9a;
}

.asset-card__overlay {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  color: #ffffff;
  background: rgba(10, 10, 14, 0.55);
  opacity: 0;
  transition: opacity 0.15s ease;
}

.asset-card__thumb--preview:hover .asset-card__overlay {
  opacity: 1;
}

.asset-card__info {
  padding: 10px 2px 6px;
}

.asset-card__name {
  overflow: hidden;
  font-size: 12px;
  color: #e5e7eb;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.asset-card__meta {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 6px;
  font-size: 11px;
  color: #7d838d;
}

.asset-card__hint {
  overflow: hidden;
  color: #6f747d;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.asset-card__actions {
  display: flex;
  gap: 4px;
  padding-top: 6px;
  border-top: 1px solid #26262c;
}

.asset-manager__modal {
  padding-top: 8px;
}

.asset-manager__modal-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.asset-manager__form {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding-top: 8px;
}

.asset-manager__form-item {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.asset-manager__form-label {
  font-size: 12px;
  color: #9aa0aa;
}

.asset-manager__file {
  display: flex;
  align-items: center;
  gap: 10px;
}

.asset-manager__file-name {
  overflow: hidden;
  font-size: 12px;
  color: #d5d9e0;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.asset-manager__file-hint {
  font-size: 12px;
  color: #6f747d;
}
</style>