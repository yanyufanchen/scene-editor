<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  NButton,
  NColorPicker,
  NForm,
  NFormItem,
  NInput,
  NSelect,
  NSlider,
} from 'naive-ui';
import {
  MATERIAL_TYPES,
  type AssetSummary,
  type MaterialDefinition,
  type MaterialMapSlot,
  type MaterialSaveRequest,
  type MaterialType,
} from '@scene/shared';
import { api, isDesktop, unwrap } from '@/services/desktop';
import { message } from '@/services/notify';

const props = defineProps<{
  asset?: AssetSummary | null;
  textures: AssetSummary[];
  saving: boolean;
  showName?: boolean;
  showFooter?: boolean;
}>();

const emit = defineEmits<{
  (e: 'submit', payload: MaterialSaveRequest): void;
  (e: 'cancel'): void;
  (e: 'textures-changed'): void;
}>();

const typeLabel: Record<MaterialType, string> = {
  MeshStandardMaterial: '标准材质 MeshStandardMaterial',
  MeshPhysicalMaterial: '物理材质 MeshPhysicalMaterial',
  MeshPhongMaterial: '高光材质 MeshPhongMaterial',
  MeshLambertMaterial: '漫反射材质 MeshLambertMaterial',
  MeshBasicMaterial: '基础材质 MeshBasicMaterial',
};

const slots: { key: MaterialMapSlot; label: string }[] = [
  { key: 'map', label: '基础颜色贴图' },
  { key: 'normalMap', label: '法线贴图' },
  { key: 'roughnessMap', label: '粗糙度贴图' },
  { key: 'metalnessMap', label: '金属度贴图' },
  { key: 'bumpMap', label: '凹凸贴图' },
  { key: 'aoMap', label: '环境光遮蔽贴图' },
  { key: 'emissiveMap', label: '自发光贴图' },
  { key: 'alphaMap', label: '透明度贴图' },
];

function emptyMaps(): Record<MaterialMapSlot, string | null> {
  return {
    map: null,
    normalMap: null,
    roughnessMap: null,
    metalnessMap: null,
    bumpMap: null,
    aoMap: null,
    emissiveMap: null,
    alphaMap: null,
  };
}

function initialMaps(): Record<MaterialMapSlot, string | null> {
  const result = emptyMaps();
  const source = props.asset?.material?.maps;
  if (source) {
    (Object.keys(source) as MaterialMapSlot[]).forEach((slot) => {
      result[slot] = assetIdOf(source[slot] ?? null);
    });
  }
  return result;
}

const name = ref(props.asset?.name ?? '未命名材质球');
const type = ref<MaterialType>(props.asset?.material?.type ?? 'MeshStandardMaterial');
const color = ref(props.asset?.material?.color ?? '#b9c6da');
const roughness = ref(props.asset?.material?.roughness ?? 0.55);
const metalness = ref(props.asset?.material?.metalness ?? 0.15);
const maps = ref<Record<MaterialMapSlot, string | null>>(initialMaps());
const uploadingSlot = ref<MaterialMapSlot | null>(null);

const typeOptions = MATERIAL_TYPES.map((value) => ({
  label: typeLabel[value],
  value,
}));

const textureOptions = computed(() =>
  props.textures.map((item) => ({ label: item.name, value: item.id })),
);

function assetIdOf(value: string | null): string | null {
  if (!value) return null;
  const matched = props.textures.find((item) => item.uri === value || item.id === value);
  return matched?.id ?? null;
}

function assetUriOf(id: string | null): string | null {
  if (!id) return null;
  return props.textures.find((item) => item.id === id)?.uri ?? null;
}

function selectedTexture(slot: MaterialMapSlot): AssetSummary | null {
  const id = maps.value[slot];
  if (!id) return null;
  return props.textures.find((item) => item.id === id) ?? null;
}

async function uploadFor(slot: MaterialMapSlot): Promise<void> {
  if (!isDesktop) return;
  uploadingSlot.value = slot;
  try {
    const result = unwrap(await api.asset.importFiles({ kind: 'texture' }));
    if (result.assets.length === 0) {
      if (result.skipped.length) message.warning(`未导入贴图：${result.skipped[0].reason}`);
      return;
    }
    maps.value[slot] = result.assets[0].id;
    emit('textures-changed');
    message.success(`已上传贴图：${result.assets[0].name}`);
  } catch (error) {
    message.error((error as Error).message);
  } finally {
    uploadingSlot.value = null;
  }
}

function buildDefinition(): MaterialDefinition {
  return {
    type: type.value,
    color: color.value,
    roughness: roughness.value,
    metalness: metalness.value,
    maps: Object.fromEntries(
      (Object.keys(maps.value) as MaterialMapSlot[])
        .map((slot) => [slot, assetUriOf(maps.value[slot])] as const)
        .filter((entry): entry is readonly [MaterialMapSlot, string] => Boolean(entry[1]),
        ),
    ) as Partial<Record<MaterialMapSlot, string>>,
  };
}

function submit(): void {
  if (!name.value.trim()) {
    message.warning('请输入材质名称');
    return;
  }
  emit('submit', {
    id: props.asset?.id,
    name: name.value.trim(),
    definition: buildDefinition(),
  });
}

defineExpose({ buildDefinition });
</script>

<template>
  <div class="material-editor">
    <n-form label-placement="top" size="small" :show-feedback="false">
      <div class="material-editor__grid">
        <n-form-item v-if="showName !== false" label="材质名称">
          <n-input v-model:value="name" placeholder="例如：金属漆" />
        </n-form-item>
        <n-form-item label="材质类型（three.js）">
          <n-select v-model:value="type" :options="typeOptions" />
        </n-form-item>
        <n-form-item label="基础颜色">
          <n-color-picker v-model:value="color" :modes="['hex']" :show-alpha="false" />
        </n-form-item>
        <n-form-item label="粗糙度">
          <n-slider v-model:value="roughness" :min="0" :max="1" :step="0.01" />
        </n-form-item>
        <n-form-item label="金属度">
          <n-slider v-model:value="metalness" :min="0" :max="1" :step="0.01" />
        </n-form-item>
      </div>
    </n-form>

    <div class="material-editor__maps">
      <div class="material-editor__maps-title">贴图通道</div>
      <div class="material-editor__maps-hint">
        可从贴图库选择，也可直接上传；上传的贴图会同时进入贴图库管理
      </div>
      <div class="map-slot-grid">
        <div v-for="slot in slots" :key="slot.key" class="map-slot">
          <div class="map-slot__head">
            <span class="map-slot__label">{{ slot.label }}</span>
            <span class="map-slot__code">{{ slot.key }}</span>
          </div>
          <div class="map-slot__body">
            <div class="map-slot__thumb">
              <img v-if="selectedTexture(slot.key)" :src="selectedTexture(slot.key)?.uri" alt="" />
              <span v-else>无</span>
            </div>
            <div class="map-slot__controls">
              <n-select
                v-model:value="maps[slot.key]"
                :options="textureOptions"
                size="small"
                clearable
                placeholder="从贴图库选择"
              />
              <div class="map-slot__buttons">
                <n-button
                  size="tiny"
                  :disabled="!isDesktop || uploadingSlot !== null"
                  :loading="uploadingSlot === slot.key"
                  @click="uploadFor(slot.key)"
                >
                  上传
                </n-button>
                <n-button
                  size="tiny"
                  quaternary
                  :disabled="!maps[slot.key]"
                  @click="maps[slot.key] = null"
                >
                  清除
                </n-button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div v-if="showFooter !== false" class="material-editor__footer">
      <n-button size="small" @click="emit('cancel')">取消</n-button>
      <n-button size="small" type="primary" :loading="saving" @click="submit">保存材质球</n-button>
    </div>
  </div>
</template>

<style scoped>
.material-editor {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.material-editor__grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px 16px;
}

.material-editor__maps {
  padding: 12px;
  border: 1px solid #2a2a31;
  border-radius: 10px;
  background: #1a1a1f;
}

.material-editor__maps-title {
  font-size: 13px;
  font-weight: 600;
}

.material-editor__maps-hint {
  margin-top: 4px;
  font-size: 11px;
  color: #7d838d;
}

.map-slot-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-top: 12px;
}

.map-slot {
  padding: 10px;
  border: 1px solid #26262c;
  border-radius: 8px;
  background: #1f1f25;
}

.map-slot__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 8px;
}

.map-slot__label {
  font-size: 12px;
  color: #d5d9e0;
}

.map-slot__code {
  font-size: 10px;
  color: #6f757e;
}

.map-slot__body {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.map-slot__thumb {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  width: 52px;
  height: 52px;
  overflow: hidden;
  font-size: 11px;
  color: #6f757e;
  background: #141418;
  border: 1px solid #2a2a31;
  border-radius: 6px;
}

.map-slot__thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.map-slot__controls {
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex: 1;
  min-width: 0;
}

.map-slot__buttons {
  display: flex;
  gap: 4px;
}

.material-editor__footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>