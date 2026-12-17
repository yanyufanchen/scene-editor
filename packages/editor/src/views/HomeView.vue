<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  NButton,
  NCard,
  NEmpty,
  NForm,
  NFormItem,
  NInput,
  NMenu,
  NModal,
  type MenuOption,
} from 'naive-ui';
import { createDefaultViewState, type ProjectSummary } from '@scene/shared';
import { useAuthStore } from '@/stores/auth';
import { api, unwrap } from '@/services/desktop';
import { dialog, message } from '@/services/notify';
import AssetManager from '@/components/AssetManager.vue';
import changelogData from '@/data/changelog.json';

const router = useRouter();
const auth = useAuthStore();

const activeMenu = ref<string>('scenes');
const menuOptions: MenuOption[] = [
  { label: '场景管理', key: 'scenes' },
  { label: '资源管理', key: 'assets' },
  { label: '文档', key: 'docs' },
];

const scenes = ref<ProjectSummary[]>([]);
const scenesLoading = ref(false);

const showCreate = ref(false);
const createName = ref('未命名场景');

const showEdit = ref(false);
const editingId = ref<string | null>(null);
const editName = ref('');
const editDesc = ref('');
const editSaving = ref(false);

interface ChangelogEntry {
  version: string;
  time: string;
  content: string[];
}

interface DocItem {
  title: string;
  available: boolean;
}

const docs: DocItem[] = [
  { title: '更新文档', available: true },
  { title: '快速上手', available: false },
  { title: '材质拖拽规则', available: false },
  { title: '资产导入说明', available: false },
];

const changelog = (changelogData as { updates: ChangelogEntry[] }).updates;
const showChangelog = ref(false);

function openDoc(doc: DocItem) {
  if (doc.available) {
    showChangelog.value = true;
  } else {
    message.info('文档内容将在后续版本补充');
  }
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

async function refreshScenes() {
  scenesLoading.value = true;
  try {
    scenes.value = unwrap(await api.project.list());
  } catch (error) {
    message.error((error as Error).message);
  } finally {
    scenesLoading.value = false;
  }
}

function openCreate() {
  createName.value = '未命名场景';
  showCreate.value = true;
}

async function submitCreate() {
  if (!createName.value.trim()) {
    message.warning('请输入场景名称');
    return;
  }
  try {
    const summary = unwrap(await api.project.create({ name: createName.value.trim() }));
    showCreate.value = false;
    message.success(`已创建场景：${summary.name}`);
    await refreshScenes();
    void router.push({ name: 'editor', query: { id: summary.id } });
  } catch (error) {
    message.error((error as Error).message);
  }
}

function enterEditor(scene: ProjectSummary) {
  void router.push({ name: 'editor', query: { id: scene.id } });
}

function openEdit(scene: ProjectSummary) {
  editingId.value = scene.id;
  editName.value = scene.name;
  editDesc.value = scene.desc ?? '';
  showEdit.value = true;
}

async function submitEdit() {
  if (!editingId.value) return;
  if (!editName.value.trim()) {
    message.warning('请输入场景名称');
    return;
  }
  editSaving.value = true;
  try {
    const opened = unwrap(await api.project.open(editingId.value));
    opened.json.meta.name = editName.value.trim();
    opened.json.meta.desc = editDesc.value.trim();
    opened.json.meta.updatedAt = new Date().toISOString();
    unwrap(
      await api.project.save({
        id: editingId.value,
        json: opened.json,
        view: opened.view ?? createDefaultViewState(opened.json),
      }),
    );
    showEdit.value = false;
    message.success('场景信息已更新');
    await refreshScenes();
  } catch (error) {
    message.error((error as Error).message);
  } finally {
    editSaving.value = false;
  }
}

function removeScene(scene: ProjectSummary) {
  dialog.warning({
    title: '删除场景',
    content: `确定删除场景「${scene.name}」吗？此操作不可恢复。`,
    positiveText: '删除',
    negativeText: '取消',
    onPositiveClick: async () => {
      try {
        unwrap(await api.project.remove(scene.id));
        message.success('已删除场景');
        await refreshScenes();
      } catch (error) {
        message.error((error as Error).message);
      }
    },
  });
}

function logout() {
  auth.logout();
  void router.replace({ name: 'login' });
}

onMounted(() => {
  void refreshScenes();
});
</script>

<template>
  <div class="home-root">
    <header class="home-header">
      <div class="home-brand">场景搭建编辑器</div>
      <div class="home-user">
        <span class="home-user__name">{{ auth.username }}</span>
        <n-button size="small" quaternary @click="logout">退出登录</n-button>
      </div>
    </header>

    <div class="home-body">
      <aside class="home-nav">
        <n-menu v-model:value="activeMenu" :options="menuOptions" />
      </aside>

      <main class="home-main">
        <section v-if="activeMenu === 'scenes'" class="home-section">
          <div class="home-section__header">
            <h2 class="home-section__title">场景管理</h2>
            <n-button type="primary" size="small" @click="openCreate">新建场景</n-button>
          </div>

          <n-empty v-if="!scenesLoading && scenes.length === 0" description="暂无场景，点击右上角新建" />

          <div class="scene-grid">
            <n-card
              v-for="scene in scenes"
              :key="scene.id"
              class="scene-card"
              size="small"
              hoverable
              @dblclick="enterEditor(scene)"
            >
              <div class="scene-card__title">{{ scene.name }}</div>
              <div class="scene-card__desc">{{ scene.desc || '暂无描述' }}</div>
              <div class="scene-card__meta">
                <span>模型 {{ scene.stats.models }}</span>
                <span>材质 {{ scene.stats.materials }}</span>
              </div>
              <div class="scene-card__time">更新于 {{ formatDate(scene.updatedAt) }}</div>
              <div class="scene-card__actions">
                <n-button size="tiny" type="primary" @click="enterEditor(scene)">进入编辑器</n-button>
                <n-button size="tiny" @click="openEdit(scene)">编辑</n-button>
                <n-button size="tiny" type="error" quaternary @click="removeScene(scene)">删除</n-button>
              </div>
            </n-card>
          </div>
        </section>

        <section v-else-if="activeMenu === 'assets'" class="home-section">
          <asset-manager />
        </section>

        <section v-else class="home-section">
          <div class="home-section__header">
            <h2 class="home-section__title">文档</h2>
          </div>
          <div class="doc-grid">
            <n-card
              v-for="doc in docs"
              :key="doc.title"
              class="doc-card"
              size="small"
              hoverable
              @click="openDoc(doc)"
            >
              <div class="doc-card__title">{{ doc.title }}</div>
              <div class="doc-card__desc">{{ doc.available ? '查看版本更新记录' : '文档内容将在后续版本补充' }}</div>
            </n-card>
          </div>
        </section>
      </main>
    </div>

    <n-modal
      v-model:show="showCreate"
      preset="card"
      title="新建场景"
      style="width: 360px"
      :mask-closable="false"
    >
      <n-form>
        <n-form-item label="场景名称">
          <n-input v-model:value="createName" placeholder="请输入场景名称" @keyup.enter="submitCreate" />
        </n-form-item>
      </n-form>
      <template #footer>
        <div class="modal-footer">
          <n-button size="small" @click="showCreate = false">取消</n-button>
          <n-button size="small" type="primary" @click="submitCreate">创建并进入</n-button>
        </div>
      </template>
    </n-modal>

    <n-modal
      v-model:show="showEdit"
      preset="card"
      title="编辑场景"
      style="width: 420px"
      :mask-closable="false"
    >
      <n-form>
        <n-form-item label="场景名称">
          <n-input v-model:value="editName" placeholder="请输入场景名称" />
        </n-form-item>
        <n-form-item label="场景描述">
          <n-input v-model:value="editDesc" type="textarea" :rows="3" placeholder="请输入场景描述" />
        </n-form-item>
      </n-form>
      <template #footer>
        <div class="modal-footer">
          <n-button size="small" @click="showEdit = false">取消</n-button>
          <n-button size="small" type="primary" :loading="editSaving" @click="submitEdit">保存</n-button>
        </div>
      </template>
    </n-modal>

    <n-modal
      v-model:show="showChangelog"
      preset="card"
      title="更新文档"
      style="width: 640px; max-width: 90vw"
    >
      <div class="changelog">
        <div v-for="entry in changelog" :key="entry.version" class="changelog__entry">
          <div class="changelog__header">
            <span class="changelog__version">{{ entry.version }}</span>
            <span class="changelog__time">{{ entry.time }}</span>
          </div>
          <ul class="changelog__list">
            <li v-for="(item, index) in entry.content" :key="index">{{ item }}</li>
          </ul>
        </div>
      </div>
    </n-modal>
  </div>
</template>

<style scoped>
.home-root {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
}

.home-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 48px;
  padding: 0 16px;
  background: #18181c;
  border-bottom: 1px solid #26262c;
}

.home-brand {
  font-size: 15px;
  font-weight: 600;
}

.home-user {
  display: flex;
  align-items: center;
  gap: 8px;
}

.home-user__name {
  color: #9aa0aa;
  font-size: 13px;
}

.home-body {
  display: flex;
  flex: 1;
  min-height: 0;
}

.home-nav {
  width: 180px;
  padding: 12px 8px;
  background: #141418;
  border-right: 1px solid #26262c;
}

.home-main {
  flex: 1;
  min-width: 0;
  padding: 20px;
  overflow: auto;
}

.home-section__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 16px;
}

.home-section__title {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
}

.scene-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 14px;
}

.scene-card__title {
  font-size: 15px;
  font-weight: 600;
}

.scene-card__desc {
  margin: 6px 0 10px;
  font-size: 12px;
  color: #8f8f9a;
  min-height: 32px;
}

.scene-card__meta {
  display: flex;
  gap: 12px;
  font-size: 12px;
  color: #9aa0aa;
}

.scene-card__time {
  margin: 8px 0;
  font-size: 12px;
  color: #6b7078;
}

.scene-card__actions {
  display: flex;
  gap: 6px;
  margin-top: 10px;
}

.doc-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 14px;
}

.doc-card__title {
  font-size: 14px;
  font-weight: 600;
}

.doc-card__desc {
  margin-top: 6px;
  font-size: 12px;
  color: #8f8f9a;
}

.changelog {
  display: flex;
  flex-direction: column;
  gap: 20px;
  max-height: 60vh;
  overflow: auto;
}

.changelog__entry {
  padding-left: 14px;
  border-left: 2px solid #33333c;
}

.changelog__header {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin-bottom: 6px;
}

.changelog__version {
  font-size: 15px;
  font-weight: 600;
  color: #63e2b7;
}

.changelog__time {
  font-size: 12px;
  color: #6b7078;
}

.changelog__list {
  margin: 0;
  padding-left: 18px;
  font-size: 13px;
  color: #9aa0aa;
  line-height: 1.9;
}

.modal-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>