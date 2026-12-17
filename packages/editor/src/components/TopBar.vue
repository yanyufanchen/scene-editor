<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { NButton, NDropdown, NInput, NModal, type DropdownOption } from 'naive-ui';
import { useProjectStore } from '@/stores/project';
import { dialog, message } from '@/services/notify';
import { api, isDesktop, unwrap } from '@/services/desktop';

const router = useRouter();
const project = useProjectStore();

const fileOptions: DropdownOption[] = [
  { label: '新建', key: 'new' },
  { label: '打开', key: 'open' },
  { label: '导出 JSON', key: 'exportJson' },
  { label: '导出预览包', key: 'exportPackage', disabled: !isDesktop },
];

const editOptions: DropdownOption[] = [
  { label: '保存', key: 'save' },
  { label: '重命名', key: 'rename' },
];

const settingsOptions = computed<DropdownOption[]>(() => {
  const scene = project.json.globalConfig.scene;
  return [
    { label: `${scene.axesHelper ? '✓ ' : ''}极坐标轴辅助`, key: 'axesHelper' },
    { type: 'divider', key: 'divider-reload' },
    { label: '刷新页面', key: 'reload' },
  ];
});

function handleFileSelect(key: string | number) {
  switch (key) {
    case 'new':
      createProject();
      break;
    case 'open':
      void openProject();
      break;
    case 'exportJson':
      void exportJson();
      break;
    case 'exportPackage':
      void exportPackage();
      break;
  }
}

function handleEditSelect(key: string | number) {
  switch (key) {
    case 'save':
      void saveProject();
      break;
    case 'rename':
      openRename();
      break;
  }
}

function handleSettingsSelect(key: string | number) {
  const config = project.json.globalConfig;
  const scene = config.scene;
  if (key === 'axesHelper') {
    project.updateConfig(
      { ...config, scene: { ...scene, axesHelper: !scene.axesHelper } },
      '切换极坐标轴辅助',
    );
    return;
  }
  if (key === 'reload') reloadEditor();
}

/** 刷新页面：重载整个编辑器，用于热更新后状态异常或界面卡死时恢复。 */
function reloadEditor() {
  const run = () => window.location.reload();
  if (!project.dirty) {
    run();
    return;
  }
  dialog.warning({
    title: '刷新页面',
    content: '当前场景有未保存的修改，刷新后这些修改会丢失。确定继续吗？',
    positiveText: '刷新',
    negativeText: '取消',
    onPositiveClick: run,
  });
}

function backHome() {
  void router.push({ name: 'home' });
}

function createProject() {
  project.newProject('未命名场景');
  message.success('已新建场景');
}

async function openProject() {
  try {
    const list = unwrap(await api.project.list());
    if (list.length === 0) {
      message.info('没有可打开的工程，请先新建');
      return;
    }
    await project.openProject(list[0].id);
    message.success(`已打开：${list[0].name}`);
  } catch (error) {
    message.error((error as Error).message);
  }
}

async function saveProject() {
  try {
    const summary = await project.saveProject();
    message.success(`已保存：${summary.name}`);
  } catch (error) {
    message.error((error as Error).message);
  }
}

async function exportJson() {
  try {
    const path = await project.exportJson();
    message.success(path ? `已导出：${path}` : '已导出场景 JSON');
  } catch (error) {
    message.error((error as Error).message);
  }
}

async function exportPackage() {
  try {
    const result = await project.exportPreviewPackage();
    message.success(`已导出预览包：${result.path}（${result.files} 个文件）`);
  } catch (error) {
    message.error((error as Error).message);
  }
}

async function openPreview() {
  try {
    project.syncCamera();
    unwrap(await api.preview.open({ json: project.json, view: project.view }));
    message.success('已在预览窗口打开当前场景');
  } catch (error) {
    message.error((error as Error).message);
  }
}

const showRename = ref(false);
const renameValue = ref('');

function openRename() {
  renameValue.value = project.json.meta.name;
  showRename.value = true;
}

function submitRename() {
  const name = renameValue.value.trim();
  if (!name) {
    message.warning('请输入场景名称');
    return;
  }
  project.renameProject(name);
  showRename.value = false;
  message.success('已重命名场景');
}
</script>

<template>
  <div class="toolbar">
    <div class="toolbar__group toolbar__menus">
      <n-dropdown :options="fileOptions" trigger="click" @select="handleFileSelect">
        <button type="button" class="menu-item">文件</button>
      </n-dropdown>
      <n-dropdown :options="editOptions" trigger="click" @select="handleEditSelect">
        <button type="button" class="menu-item">编辑</button>
      </n-dropdown>
      <n-dropdown :options="settingsOptions" trigger="click" @select="handleSettingsSelect">
        <button type="button" class="menu-item">设置</button>
      </n-dropdown>
    </div>

    <div class="toolbar__spacer" />

    <span class="toolbar__title">{{ project.title }}</span>

    <div class="toolbar__spacer" />

    <div class="toolbar__group">
      <n-button size="small" quaternary @click="backHome">返回</n-button>
      <n-button size="small" :disabled="!isDesktop" @click="openPreview">预览</n-button>
    </div>

    <n-modal
      v-model:show="showRename"
      preset="card"
      title="重命名场景"
      style="width: 360px"
      :mask-closable="false"
    >
      <div class="rename-form">
        <n-input
          v-model:value="renameValue"
          placeholder="请输入场景名称"
          @keyup.enter="submitRename"
        />
        <div class="rename-actions">
          <n-button size="small" @click="showRename = false">取消</n-button>
          <n-button size="small" type="primary" @click="submitRename">确定</n-button>
        </div>
      </div>
    </n-modal>
  </div>
</template>

<style scoped>
.toolbar__menus {
  gap: 2px;
  padding-right: 8px;
  border-right: 1px solid #26262c;
}

.menu-item {
  padding: 4px 10px;
  font-family: inherit;
  font-size: 12px;
  color: #cbd0d8;
  background: transparent;
  border: none;
  border-radius: 4px;
  cursor: pointer;
}

.menu-item:hover {
  background: #26262c;
  color: #ffffff;
}

.toolbar__title {
  max-width: 40%;
  overflow: hidden;
  font-size: 13px;
  color: #e5e7eb;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rename-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.rename-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>