<script setup lang="ts">
import { computed, ref } from 'vue';
import { NButton, NForm, NFormItem, NInput, NTag } from 'naive-ui';
import type { AssetKind, AssetPickResult, AssetSummary } from '@scene/shared';
import { api, isDesktop, unwrap } from '@/services/desktop';
import { message } from '@/services/notify';
import MaterialEditor from './MaterialEditor.vue';

const props = defineProps<{
  mode: 'create' | 'edit';
  kind: AssetKind;
  asset?: AssetSummary | null;
  textures: AssetSummary[];
}>();

const emit = defineEmits<{
  (e: 'saved'): void;
  (e: 'cancel'): void;
  (e: 'textures-changed'): void;
}>();

const kindLabel: Record<AssetKind, string> = {
  model: '模型',
  texture: '贴图',
  material: '材质球',
  other: '其他',
};

const name = ref(props.asset?.name ?? '');
const picked = ref<AssetPickResult | null>(null);
const picking = ref(false);
const submitting = ref(false);
const materialRef = ref<InstanceType<typeof MaterialEditor> | null>(null);

const isMaterial = computed(() => props.kind === 'material');
const isCreate = computed(() => props.mode === 'create');

const namePlaceholder = computed(() => {
  if (props.kind === 'model') return '例如：红色木箱';
  if (props.kind === 'texture') return '例如：木纹贴图';
  return '例如：金属漆';
});

const extHint = computed(() =>
  props.kind === 'model' ? '支持 glb / gltf / obj' : '支持 png / jpg / webp / ktx2',
);

function formatSize(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

async function pickFile(): Promise<void> {
  if (!isDesktop) return;
  picking.value = true;
  try {
    const files = unwrap(await api.asset.pick({ kind: props.kind === 'texture' ? 'texture' : 'model' }));
    if (files.length === 0) return;
    picked.value = files[0];
    if (!name.value.trim()) name.value = files[0].name.replace(files[0].ext, '');
  } catch (error) {
    message.error((error as Error).message);
  } finally {
    picking.value = false;
  }
}

async function submit(): Promise<void> {
  if (!isDesktop || submitting.value) return;

  const displayName = name.value.trim();
  if (!displayName) {
    message.warning('请输入名称');
    return;
  }

  submitting.value = true;
  try {
    if (isMaterial.value) {
      const definition = materialRef.value?.buildDefinition();
      if (!definition) {
        message.error('材质表单尚未就绪');
        return;
      }
      if (props.mode === 'edit' && props.asset) {
        unwrap(await api.asset.update({ id: props.asset.id, name: displayName, material: definition }));
        message.success('材质球已更新');
      } else {
        unwrap(await api.asset.saveMaterial({ name: displayName, definition }));
        message.success(`已新增材质球：${displayName}`);
      }
      emit('saved');
      return;
    }

    if (props.mode === 'edit' && props.asset) {
      unwrap(await api.asset.update({ id: props.asset.id, name: displayName }));
      message.success(`${kindLabel[props.kind]}已更新`);
      emit('saved');
      return;
    }

    if (!picked.value) {
      message.warning('请先选择要上传的文件');
      return;
    }
    const result = unwrap(
      await api.asset.importFiles({
        kind: props.kind === 'texture' ? 'texture' : 'model',
        name: displayName,
        paths: [picked.value.path],
      }),
    );
    if (result.assets.length === 0) {
      message.warning(result.skipped[0]?.reason ?? '未导入资产');
      return;
    }
    message.success(`已新增${kindLabel[props.kind]}：${result.assets[0].name}`);
    emit('saved');
  } catch (error) {
    message.error((error as Error).message);
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="asset-form">
    <div class="asset-form__meta">
      <n-tag size="small" :bordered="false">{{ kindLabel[kind] }}</n-tag>
      <span class="asset-form__mode">{{ isCreate ? '新增' : '编辑' }}</span>
    </div>

    <n-form label-placement="top" size="small" :show-feedback="false">
      <n-form-item label="名称">
        <n-input v-model:value="name" :placeholder="namePlaceholder" />
      </n-form-item>
    </n-form>

    <div v-if="isCreate && !isMaterial" class="asset-form__upload">
      <div class="asset-form__upload-head">
        <span class="asset-form__upload-label">
          {{ kind === 'model' ? '模型文件' : '贴图文件' }}
        </span>
        <span class="asset-form__upload-hint">{{ extHint }}</span>
      </div>

      <div v-if="picked" class="asset-form__file">
        <div class="asset-form__file-ext">{{ picked.ext.replace('.', '').toUpperCase() }}</div>
        <div class="asset-form__file-info">
          <div class="asset-form__file-name" :title="picked.name">{{ picked.name }}</div>
          <div class="asset-form__file-size">{{ formatSize(picked.size) }}</div>
        </div>
        <n-button size="tiny" quaternary @click="picked = null">移除</n-button>
      </div>
      <n-button
        v-else
        class="asset-form__picker"
        dashed
        block
        size="small"
        :loading="picking"
        @click="pickFile"
      >
        选择文件
      </n-button>
    </div>

    <div v-else-if="isMaterial" class="asset-form__material">
      <material-editor
        ref="materialRef"
        :asset="asset ?? null"
        :textures="textures"
        :saving="submitting"
        :show-name="false"
        :show-footer="false"
        @textures-changed="emit('textures-changed')"
      />
    </div>

    <div v-else class="asset-form__file-note">
      当前文件：{{ asset?.file ?? asset?.name }}
    </div>

    <div class="asset-form__footer">
      <n-button size="small" @click="emit('cancel')">取消</n-button>
      <n-button size="small" type="primary" :loading="submitting" @click="submit">
        {{ isCreate ? '确定新增' : '保存修改' }}
      </n-button>
    </div>
  </div>
</template>

<style scoped>
.asset-form {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.asset-form__meta {
  display: flex;
  align-items: center;
  gap: 8px;
}

.asset-form__mode {
  font-size: 12px;
  color: #7d838d;
}

.asset-form__upload {
  padding: 12px;
  border: 1px solid #2a2a31;
  border-radius: 10px;
  background: #1a1a1f;
}

.asset-form__upload-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 10px;
}

.asset-form__upload-label {
  font-size: 13px;
  font-weight: 600;
}

.asset-form__upload-hint {
  font-size: 11px;
  color: #7d838d;
}

.asset-form__picker {
  height: 72px;
}

.asset-form__file {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px;
  border: 1px solid #26262c;
  border-radius: 8px;
  background: #1f1f25;
}

.asset-form__file-ext {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  width: 44px;
  height: 44px;
  font-size: 12px;
  font-weight: 600;
  color: #8f8f9a;
  background: #141418;
  border: 1px solid #2a2a31;
  border-radius: 6px;
}

.asset-form__file-info {
  flex: 1;
  min-width: 0;
}

.asset-form__file-name {
  overflow: hidden;
  font-size: 12px;
  color: #e5e7eb;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.asset-form__file-size {
  margin-top: 2px;
  font-size: 11px;
  color: #7d838d;
}

.asset-form__file-note {
  padding: 10px 12px;
  font-size: 12px;
  color: #7d838d;
  background: #1a1a1f;
  border: 1px solid #2a2a31;
  border-radius: 8px;
}

.asset-form__footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>