<script setup lang="ts">
import { computed } from 'vue';
import {
  NButton,
  NCollapse,
  NCollapseItem,
  NColorPicker,
  NInput,
  NInputNumber,
  NSelect,
  NSlider,
  NSwitch,
  NTag,
} from 'naive-ui';
import {
  MATERIAL_MAP_SLOTS,
  MATERIAL_TYPES,
  modelTypeDefinition,
  type MaterialDefinition,
  type SceneModel,
  type Transform,
  type Vec3,
} from '@scene/shared';
import { useProjectStore } from '@/stores/project';

const props = defineProps<{ model: SceneModel }>();
const project = useProjectStore();

const typeDefinition = computed(() => modelTypeDefinition(props.model.type));
const material = computed(() => project.selectedMaterial);
const axes = ['x', 'y', 'z'] as const;

const materialOptions = computed(() =>
  project.materials.map((item) => ({
    label: `${item.name}（${project.materialUsage(item.id)} 处）`,
    value: item.id,
  })),
);

const materialTypeOptions = MATERIAL_TYPES.map((value) => ({ label: value, value }));

const textureOptions = computed(() =>
  project.assetIndex
    .filter((asset) => asset.kind === 'texture')
    .map((asset) => ({ label: asset.name, value: asset.uri })),
);

function patchTransform(kind: keyof Transform, axis: keyof Vec3, value: number | null) {
  if (value === null) return;
  const next: Transform = {
    position: { ...props.model.transform.position },
    rotation: { ...props.model.transform.rotation },
    scale: { ...props.model.transform.scale },
  };
  next[kind] = { ...next[kind], [axis]: value };
  project.updateModelTransform(props.model.id, next);
}

function rename(name: string) {
  if (!name.trim() || name === props.model.name) return;
  project.updateModel(props.model.id, { name: name.trim() }, '重命名模型');
}

function patchModel(patch: Partial<SceneModel>, label: string) {
  project.updateModel(props.model.id, patch, label);
}

function patchParam(key: string, value: number | null) {
  if (value === null) return;
  patchModel({ params: { ...props.model.params, [key]: value } }, '修改模型参数');
}

function patchMaterial(patch: Partial<MaterialDefinition>, label: string) {
  if (!material.value) return;
  project.updateMaterial(material.value.id, patch, label);
}

function setMap(slot: (typeof MATERIAL_MAP_SLOTS)[number], uri: string | null) {
  if (!material.value) return;
  const maps = { ...material.value.maps };
  if (uri) maps[slot] = uri;
  else delete maps[slot];
  patchMaterial({ maps }, '修改材质贴图');
}

function assignMaterial(id: string | null) {
  project.assignMaterial(props.model.id, id);
}

function instantiateMaterial() {
  const source = material.value;
  if (!source) {
    project.addMaterialInstanceToModel(props.model.id, {}, '新材质');
    return;
  }
  const { id: _id, name, ...definition } = source;
  project.addMaterialInstanceToModel(props.model.id, definition, `${name} 副本`);
}

function removeModel() {
  project.removeModel(props.model.id);
}
</script>

<template>
  <div class="model-inspector">
    <div class="inspector-head">
      <span class="panel-title">对象属性</span>
      <n-button size="tiny" type="error" quaternary @click="removeModel">删除对象</n-button>
    </div>

    <div class="field">
      <span class="field-label">名称</span>
      <n-input
        :value="model.name"
        size="small"
        @update:value="rename"
        @keyup.enter="(event) => (event.target as HTMLInputElement).blur()"
      />
    </div>
    <div class="field">
      <span class="field-label">类型</span>
      <div class="field-value">
        <n-tag size="small" :bordered="false">{{ typeDefinition.label }}</n-tag>
        <span v-if="model.assetId" class="field-hint">{{ model.assetId }}</span>
      </div>
    </div>
    <div class="field">
      <span class="field-label">显示</span>
      <n-switch
        :value="model.visible"
        size="small"
        @update:value="(value) => patchModel({ visible: value }, value ? '显示模型' : '隐藏模型')"
      />
    </div>
    <div class="field">
      <span class="field-label">锁定</span>
      <n-switch
        :value="model.locked"
        size="small"
        @update:value="(value) => patchModel({ locked: value }, value ? '锁定模型' : '解锁模型')"
      />
    </div>

    <n-collapse :default-expanded-names="['transform', 'params', 'material']">
      <n-collapse-item title="变换" name="transform">
        <div class="vec-block">
          <span class="vec-title">位置</span>
          <div class="vec-row">
            <n-input-number
              v-for="axis in axes"
              :key="`p-${axis}`"
              :value="model.transform.position[axis]"
              :step="0.1"
              size="small"
              @update:value="(value) => patchTransform('position', axis, value)"
            />
          </div>
        </div>
        <div class="vec-block">
          <span class="vec-title">旋转（度）</span>
          <div class="vec-row">
            <n-input-number
              v-for="axis in axes"
              :key="`r-${axis}`"
              :value="model.transform.rotation[axis]"
              :step="5"
              size="small"
              @update:value="(value) => patchTransform('rotation', axis, value)"
            />
          </div>
        </div>
        <div class="vec-block">
          <span class="vec-title">缩放</span>
          <div class="vec-row">
            <n-input-number
              v-for="axis in axes"
              :key="`s-${axis}`"
              :value="model.transform.scale[axis]"
              :step="0.1"
              :min="0.01"
              size="small"
              @update:value="(value) => patchTransform('scale', axis, value)"
            />
          </div>
        </div>
      </n-collapse-item>

      <n-collapse-item v-if="typeDefinition.params.length > 0" title="模型参数" name="params">
        <div v-for="param in typeDefinition.params" :key="param.key" class="field">
          <span class="field-label">{{ param.label }}</span>
          <div class="field-slider">
            <n-slider
              :value="model.params[param.key] ?? param.min"
              :min="param.min"
              :max="param.max"
              :step="param.step"
              @update:value="(value) => patchParam(param.key, value)"
            />
            <n-input-number
              :value="model.params[param.key] ?? param.min"
              :min="param.min"
              :max="param.max"
              :step="param.step"
              size="small"
              class="field-number"
              @update:value="(value) => patchParam(param.key, value)"
            />
          </div>
        </div>
      </n-collapse-item>

      <n-collapse-item title="材质" name="material">
        <div class="field">
          <span class="field-label">使用材质</span>
          <n-select
            :value="model.materialId"
            :options="materialOptions"
            size="small"
            clearable
            placeholder="未指定材质"
            @update:value="assignMaterial"
          />
        </div>
        <div class="material-actions">
          <n-button size="tiny" block @click="instantiateMaterial">实例化材质副本</n-button>
        </div>

        <template v-if="material">
          <div class="field">
            <span class="field-label">材质名称</span>
            <n-input
              :value="material.name"
              size="small"
              @update:value="(value) => project.updateMaterial(material!.id, { name: value }, '重命名材质')"
            />
          </div>
          <div class="field">
            <span class="field-label">材质类型</span>
            <n-select
              :value="material.type"
              :options="materialTypeOptions"
              size="small"
              @update:value="(value) => patchMaterial({ type: value }, '切换材质类型')"
            />
          </div>
          <div class="field">
            <span class="field-label">基础色</span>
            <n-color-picker
              :value="material.color"
              :show-alpha="false"
              size="small"
              @update:value="(value) => patchMaterial({ color: value }, '调整材质颜色')"
            />
          </div>
          <div class="field">
            <span class="field-label">粗糙度</span>
            <n-slider
              :value="material.roughness"
              :min="0"
              :max="1"
              :step="0.01"
              @update:value="(value) => patchMaterial({ roughness: value }, '调整粗糙度')"
            />
          </div>
          <div class="field">
            <span class="field-label">金属度</span>
            <n-slider
              :value="material.metalness"
              :min="0"
              :max="1"
              :step="0.01"
              @update:value="(value) => patchMaterial({ metalness: value }, '调整金属度')"
            />
          </div>
          <div class="field">
            <span class="field-label">不透明度</span>
            <n-slider
              :value="material.opacity ?? 1"
              :min="0"
              :max="1"
              :step="0.01"
              @update:value="(value) => patchMaterial({ opacity: value }, '调整不透明度')"
            />
          </div>
          <div class="field">
            <span class="field-label">自发光色</span>
            <n-color-picker
              :value="material.emissive ?? '#000000'"
              :show-alpha="false"
              size="small"
              @update:value="(value) => patchMaterial({ emissive: value }, '调整自发光')"
            />
          </div>
          <div class="field">
            <span class="field-label">线框</span>
            <n-switch
              :value="material.wireframe ?? false"
              size="small"
              @update:value="(value) => patchMaterial({ wireframe: value }, '切换线框')"
            />
          </div>
          <div class="field">
            <span class="field-label">平面着色</span>
            <n-switch
              :value="material.flatShading ?? false"
              size="small"
              @update:value="(value) => patchMaterial({ flatShading: value }, '切换平面着色')"
            />
          </div>

          <div class="vec-title">贴图</div>
          <div v-for="slot in MATERIAL_MAP_SLOTS" :key="slot" class="field">
            <span class="field-label">{{ slot }}</span>
            <n-select
              :value="material.maps[slot] ?? null"
              :options="textureOptions"
              size="small"
              clearable
              placeholder="未指定"
              @update:value="(value) => setMap(slot, value)"
            />
          </div>
        </template>
        <div v-else class="field-hint">该模型尚未指定材质</div>
      </n-collapse-item>
    </n-collapse>
  </div>
</template>

<style scoped>
.model-inspector {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.inspector-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.inspector-head .panel-title {
  margin: 0;
}

.field {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 8px;
}

.field-label {
  flex: 0 0 78px;
  font-size: 12px;
  color: #a9afb8;
}

.field > :deep(.n-input),
.field > :deep(.n-select),
.field > :deep(.n-input-number) {
  flex: 1;
  min-width: 0;
}

.field-slider {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 8px;
}

.field-slider :deep(.n-slider) {
  flex: 1;
}

.field-number {
  width: 84px;
}

.field-value {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.field-hint {
  overflow: hidden;
  font-size: 11px;
  color: #7d838d;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.vec-block {
  margin-bottom: 10px;
}

.vec-title {
  display: block;
  margin-bottom: 6px;
  font-size: 11px;
  color: #7d838d;
}

.vec-row {
  display: flex;
  gap: 6px;
}

.vec-row > * {
  flex: 1;
  min-width: 0;
}

.material-actions {
  margin: 4px 0 10px;
}
</style>