<script setup lang="ts">
import { computed } from 'vue';
import {
  NButton,
  NCollapse,
  NCollapseItem,
  NColorPicker,
  NInputNumber,
  NSelect,
  NSlider,
  NSwitch,
} from 'naive-ui';
import {
  QUALITY_PRESETS,
  type CameraSettings,
  type ControlSettings,
  type RendererSettings,
  type SceneGlobalConfig,
  type SceneSettings,
  type SkySettings,
  type SunSettings,
  type Vec3,
} from '@scene/shared';
import { useProjectStore } from '@/stores/project';

const project = useProjectStore();
const config = computed(() => project.json.globalConfig);

const qualityOptions = Object.keys(QUALITY_PRESETS).map((key) => ({
  label: `${QUALITY_PRESETS[key as keyof typeof QUALITY_PRESETS].label}（${key}）`,
  value: key,
}));

const skyKindOptions = [
  { label: '物理大气天空', value: 'physical' },
  { label: '渐变天空', value: 'gradient' },
  { label: '纯色天空', value: 'color' },
];

const tonemappingOptions = [
  { label: 'ACES Filmic', value: 'ACESFilmic' },
  { label: 'Linear', value: 'Linear' },
  { label: '不做映射', value: 'None' },
];

const shadowSizeOptions = [
  { label: '1024', value: 1024 },
  { label: '2048', value: 2048 },
  { label: '4096', value: 4096 },
];

function commit(next: SceneGlobalConfig, label: string) {
  project.updateConfig(next, label);
}

function patchSection<K extends keyof SceneGlobalConfig>(
  section: K,
  patch: Partial<SceneGlobalConfig[K]>,
  label: string,
) {
  commit({ ...config.value, [section]: { ...config.value[section], ...patch } }, label);
}

function patchScene(patch: Partial<SceneSettings>, label: string) {
  patchSection('scene', patch, label);
}

function patchAmbient(patch: Partial<SceneSettings['ambient']>, label: string) {
  patchScene({ ambient: { ...config.value.scene.ambient, ...patch } }, label);
}

function patchFog(patch: Partial<SceneSettings['fog']>, label: string) {
  patchScene({ fog: { ...config.value.scene.fog, ...patch } }, label);
}

function patchSky(patch: Partial<SkySettings>, label: string) {
  patchSection('sky', patch, label);
}

function patchSun(patch: Partial<SunSettings>, label: string) {
  patchSection('sun', patch, label);
}

function formatTimeOfDay(hours: number | undefined): string {
  const value = Number.isFinite(hours) ? (hours as number) : 12;
  const total = Math.round(value * 60) % 1440;
  const hh = Math.floor(total / 60);
  const mm = total % 60;
  return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
}

function patchCamera(patch: Partial<CameraSettings>, label: string) {
  const next = { ...config.value.camera, ...patch };
  commit({ ...config.value, camera: next }, label);
  project.scene?.setCamera(next);
}

function patchCameraPosition(axis: keyof Vec3, value: number | null) {
  if (value === null) return;
  patchCamera({ position: { ...config.value.camera.position, [axis]: value } }, '调整相机位置');
}

function patchCameraTarget(axis: keyof Vec3, value: number | null) {
  if (value === null) return;
  patchCamera({ target: { ...config.value.camera.target, [axis]: value } }, '调整相机目标');
}

function patchControls(patch: Partial<ControlSettings>, label: string) {
  patchSection('controls', patch, label);
}

function patchRenderer(patch: Partial<RendererSettings>, label: string) {
  patchSection('renderer', patch, label);
}

function applyQuality(quality: string) {
  const preset = QUALITY_PRESETS[quality as keyof typeof QUALITY_PRESETS];
  if (!preset) return;
  patchRenderer(
    {
      quality: quality as RendererSettings['quality'],
      pixelRatio: preset.pixelRatio,
      antialias: preset.antialias,
      shadowMapSize: preset.shadowMapSize,
    },
    `切换画质 ${preset.label}`,
  );
}

function captureCamera() {
  project.syncCamera();
}

function polarDegrees(): number {
  return Math.round((config.value.controls.maxPolarAngle * 180) / Math.PI);
}

function setPolarDegrees(value: number | null) {
  if (value === null) return;
  patchControls({ maxPolarAngle: (value * Math.PI) / 180 }, '调整视角限制');
}
</script>

<template>
  <div class="config-panel">
    <n-collapse :default-expanded-names="['scene', 'sky', 'sun', 'camera', 'controls', 'renderer']">
      <n-collapse-item title="场景" name="scene">
        <div class="cfg-row">
          <span class="cfg-label">世界尺寸（米）</span>
          <n-input-number
            :value="config.scene.worldSize"
            :min="1"
            :max="10000"
            size="small"
            @update:value="(value) => value !== null && patchScene({ worldSize: value }, '调整世界尺寸')"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">极坐标轴辅助</span>
          <n-switch
            :value="config.scene.axesHelper"
            size="small"
            @update:value="(value) => patchScene({ axesHelper: value }, '切换极坐标轴辅助')"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">背景色</span>
          <n-color-picker
            :value="config.scene.background"
            :show-alpha="false"
            size="small"
            @update:value="(value) => patchScene({ background: value }, '调整背景色')"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">环境光颜色</span>
          <n-color-picker
            :value="config.scene.ambient.color"
            :show-alpha="false"
            size="small"
            @update:value="(value) => patchAmbient({ color: value }, '调整环境光')"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">环境光强度</span>
          <n-slider
            :value="config.scene.ambient.intensity"
            :min="0"
            :max="4"
            :step="0.05"
            @update:value="(value) => patchAmbient({ intensity: value }, '调整环境光强度')"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">雾效</span>
          <n-switch
            :value="config.scene.fog.enabled"
            size="small"
            @update:value="(value) => patchFog({ enabled: value }, '切换雾效')"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">雾颜色</span>
          <n-color-picker
            :value="config.scene.fog.color"
            :show-alpha="false"
            size="small"
            @update:value="(value) => patchFog({ color: value }, '调整雾颜色')"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">雾浓度</span>
          <n-slider
            :value="config.scene.fog.density"
            :min="0"
            :max="0.1"
            :step="0.001"
            @update:value="(value) => patchFog({ density: value }, '调整雾浓度')"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">雾起始距离（米）</span>
          <n-input-number
            :value="config.scene.fog.start"
            :min="0"
            :max="5000"
            :step="10"
            size="small"
            @update:value="(value) => value !== null && patchFog({ start: value }, '调整雾起始距离')"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">雾层高度（米）</span>
          <n-input-number
            :value="config.scene.fog.height"
            :min="-200"
            :max="1000"
            :step="5"
            size="small"
            @update:value="(value) => value !== null && patchFog({ height: value }, '调整雾层高度')"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">高度衰减</span>
          <n-slider
            :value="config.scene.fog.falloff"
            :min="0"
            :max="0.2"
            :step="0.005"
            @update:value="(value) => patchFog({ falloff: value }, '调整雾高度衰减')"
          />
        </div>
      </n-collapse-item>

      <n-collapse-item title="天空" name="sky">
        <div class="cfg-row">
          <span class="cfg-label">天空类型</span>
          <n-select
            :value="config.sky.kind"
            :options="skyKindOptions"
            size="small"
            @update:value="(value) => patchSky({ kind: value }, '切换天空类型')"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">天顶颜色</span>
          <n-color-picker
            :value="config.sky.topColor"
            :show-alpha="false"
            size="small"
            @update:value="(value) => patchSky({ topColor: value }, '调整天顶颜色')"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">地平线颜色</span>
          <n-color-picker
            :value="config.sky.bottomColor"
            :show-alpha="false"
            size="small"
            @update:value="(value) => patchSky({ bottomColor: value }, '调整地平线颜色')"
          />
        </div>
      </n-collapse-item>

      <n-collapse-item title="太阳" name="sun">
        <div class="cfg-row">
          <span class="cfg-label">时间</span>
          <n-slider
            :value="config.sun.timeOfDay ?? 9.5"
            :min="0"
            :max="24"
            :step="0.1"
            :format-tooltip="formatTimeOfDay"
            @update:value="(value) => patchSun({ timeOfDay: value }, '调整时间')"
          />
        </div>
        <div class="cfg-hint">当前时间 {{ formatTimeOfDay(config.sun.timeOfDay) }}</div>
        <div class="cfg-row">
          <span class="cfg-label">光照强度</span>
          <n-slider
            :value="config.sun.intensity"
            :min="0"
            :max="8"
            :step="0.1"
            @update:value="(value) => patchSun({ intensity: value }, '调整太阳强度')"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">光照颜色</span>
          <n-color-picker
            :value="config.sun.color"
            :show-alpha="false"
            size="small"
            @update:value="(value) => patchSun({ color: value }, '调整太阳颜色')"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">投射阴影</span>
          <n-switch
            :value="config.sun.shadow"
            size="small"
            @update:value="(value) => patchSun({ shadow: value }, '切换阴影')"
          />
        </div>
      </n-collapse-item>

      <n-collapse-item title="相机" name="camera">
        <div class="cfg-row">
          <span class="cfg-label">视野 FOV</span>
          <n-slider
            :value="config.camera.fov"
            :min="20"
            :max="100"
            :step="1"
            @update:value="(value) => patchCamera({ fov: value }, '调整相机视野')"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">近裁剪面</span>
          <n-input-number
            :value="config.camera.near"
            :min="0.01"
            :step="0.1"
            size="small"
            @update:value="(value) => value !== null && patchCamera({ near: value }, '调整近裁剪面')"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">远裁剪面</span>
          <n-input-number
            :value="config.camera.far"
            :min="10"
            :step="50"
            size="small"
            @update:value="(value) => value !== null && patchCamera({ far: value }, '调整远裁剪面')"
          />
        </div>
        <div class="cfg-subtitle">相机位置</div>
        <div class="cfg-row cfg-row--vec">
          <n-input-number
            v-for="axis in (['x', 'y', 'z'] as const)"
            :key="axis"
            :value="config.camera.position[axis]"
            size="small"
            @update:value="(value) => patchCameraPosition(axis, value)"
          />
        </div>
        <div class="cfg-subtitle">观察目标</div>
        <div class="cfg-row cfg-row--vec">
          <n-input-number
            v-for="axis in (['x', 'y', 'z'] as const)"
            :key="axis"
            :value="config.camera.target[axis]"
            size="small"
            @update:value="(value) => patchCameraTarget(axis, value)"
          />
        </div>
        <n-button size="tiny" block @click="captureCamera">将当前视角写入配置</n-button>
      </n-collapse-item>

      <n-collapse-item title="控制器" name="controls">
        <div class="cfg-row">
          <span class="cfg-label">阻尼</span>
          <n-switch
            :value="config.controls.enableDamping"
            size="small"
            @update:value="(value) => patchControls({ enableDamping: value }, '切换阻尼')"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">阻尼系数</span>
          <n-slider
            :value="config.controls.dampingFactor"
            :min="0.01"
            :max="0.4"
            :step="0.01"
            @update:value="(value) => patchControls({ dampingFactor: value }, '调整阻尼系数')"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">最近距离</span>
          <n-slider
            :value="config.controls.minDistance"
            :min="0.5"
            :max="20"
            :step="0.5"
            @update:value="(value) => patchControls({ minDistance: value }, '调整最近距离')"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">最远距离</span>
          <n-slider
            :value="config.controls.maxDistance"
            :min="20"
            :max="600"
            :step="10"
            @update:value="(value) => patchControls({ maxDistance: value }, '调整最远距离')"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">最大俯仰角</span>
          <n-input-number
            :value="polarDegrees()"
            :min="20"
            :max="90"
            size="small"
            @update:value="setPolarDegrees"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">缩放速度</span>
          <n-slider
            :value="config.controls.zoomSpeed"
            :min="0.2"
            :max="3"
            :step="0.1"
            @update:value="(value) => patchControls({ zoomSpeed: value }, '调整缩放速度')"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">旋转速度</span>
          <n-slider
            :value="config.controls.rotateSpeed"
            :min="0.2"
            :max="3"
            :step="0.1"
            @update:value="(value) => patchControls({ rotateSpeed: value }, '调整旋转速度')"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">平移速度</span>
          <n-slider
            :value="config.controls.panSpeed"
            :min="0.2"
            :max="3"
            :step="0.1"
            @update:value="(value) => patchControls({ panSpeed: value }, '调整平移速度')"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">自动旋转</span>
          <n-switch
            :value="config.controls.autoRotate"
            size="small"
            @update:value="(value) => patchControls({ autoRotate: value }, '切换自动旋转')"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">旋转速度倍率</span>
          <n-slider
            :value="config.controls.autoRotateSpeed"
            :min="0.2"
            :max="5"
            :step="0.1"
            @update:value="(value) => patchControls({ autoRotateSpeed: value }, '调整自动旋转速度')"
          />
        </div>
      </n-collapse-item>

      <n-collapse-item title="渲染" name="renderer">
        <div class="cfg-row">
          <span class="cfg-label">画质预设</span>
          <n-select
            :value="config.renderer.quality"
            :options="qualityOptions"
            size="small"
            @update:value="applyQuality"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">曝光</span>
          <n-slider
            :value="config.renderer.exposure"
            :min="0.2"
            :max="2.5"
            :step="0.05"
            @update:value="(value) => patchRenderer({ exposure: value }, '调整曝光')"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">色调映射</span>
          <n-select
            :value="config.renderer.tonemapping"
            :options="tonemappingOptions"
            size="small"
            @update:value="(value) => patchRenderer({ tonemapping: value }, '切换色调映射')"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">阴影贴图</span>
          <n-select
            :value="config.renderer.shadowMapSize"
            :options="shadowSizeOptions"
            size="small"
            @update:value="(value) => patchRenderer({ shadowMapSize: value }, '调整阴影精度')"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">抗锯齿</span>
          <n-switch
            :value="config.renderer.antialias"
            size="small"
            @update:value="(value) => patchRenderer({ antialias: value }, '切换抗锯齿')"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">像素比</span>
          <n-slider
            :value="config.renderer.pixelRatio"
            :min="0.5"
            :max="2"
            :step="0.25"
            @update:value="(value) => patchRenderer({ pixelRatio: value }, '调整像素比')"
          />
        </div>
      </n-collapse-item>
    </n-collapse>
  </div>
</template>

<style scoped>
.config-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.cfg-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 8px;
}

.cfg-row > :deep(.n-slider) {
  flex: 1;
  max-width: 160px;
}

.cfg-label {
  flex: 0 0 auto;
  font-size: 12px;
  color: #a9afb8;
}

.cfg-hint {
  margin: -4px 0 10px;
  font-size: 11px;
  color: #7d838d;
}

.cfg-subtitle {
  margin: 10px 0 6px;
  font-size: 11px;
  color: #7d838d;
}

.cfg-row--vec {
  justify-content: flex-start;
}

.cfg-row--vec > * {
  flex: 1;
}
</style>