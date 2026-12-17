<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  NButton,
  NCollapse,
  NCollapseItem,
  NInputNumber,
  NSlider,
  NSwitch,
} from 'naive-ui';
import type { TerrainBrushMode } from '@scene/shared';
import { useProjectStore } from '@/stores/project';
import { useUiStore } from '@/stores/ui';

const project = useProjectStore();
const ui = useUiStore();

const terrain = computed(() => project.terrain);

// 重建地形开销较大：滑块拖动时只改本地草稿，松手后才写回场景与历史。
const heightDraft = ref(terrain.value.heightScale);
const erosionDraft = ref(terrain.value.erosion);
const plainDraft = ref(terrain.value.plainRatio);
watch(
  terrain,
  (state) => {
    heightDraft.value = state.heightScale;
    erosionDraft.value = state.erosion;
    plainDraft.value = state.plainRatio;
  },
  { immediate: true },
);

const brushModes: { value: TerrainBrushMode; label: string }[] = [
  { value: 'raise', label: '抬升' },
  { value: 'lower', label: '下沉' },
  { value: 'smooth', label: '平滑' },
  { value: 'flatten', label: '压平' },
];

function toggleEditing(editing: boolean) {
  project.setTerrainEditing(editing);
  ui.setStatus(
    editing ? '地形编辑已开启，在地表拖动即可用刷子绘制（Esc 结束）' : '地形编辑已结束',
  );
}

function patchTerrain(patch: Parameters<typeof project.updateTerrain>[0], label: string) {
  project.updateTerrain(patch, label);
}

function regenerate() {
  const seed = Math.floor(Math.random() * 100000);
  patchTerrain({ seed }, '重新生成地形');
}

function clearStrokes() {
  patchTerrain({ strokes: [] }, '清空地形笔触');
}

function setBrushMode(mode: TerrainBrushMode) {
  ui.setTerrainBrush({ mode });
}

function commitHeightScale() {
  if (heightDraft.value === terrain.value.heightScale) return;
  patchTerrain({ heightScale: heightDraft.value }, '调整地形高度');
}

function commitErosion() {
  if (erosionDraft.value === terrain.value.erosion) return;
  patchTerrain({ erosion: erosionDraft.value }, '调整侵蚀强度');
}

function commitPlainRatio() {
  if (plainDraft.value === terrain.value.plainRatio) return;
  patchTerrain({ plainRatio: plainDraft.value }, '调整平原范围');
}
</script>

<template>
  <div class="terrain-panel">
    <div class="panel-title">地形</div>
    <div class="terrain-hint">
      <template v-if="project.terrainEditing">
        编辑中：在地表左键拖动即可绘制，按 Esc 或关闭「开始编辑」结束编辑。
      </template>
      <template v-else>
        新建场景自带一块地形：中间是贴地平原，外围隆起成起伏的山体。
        打开下方「开始编辑」后即可在地表拖动刷子抬升、下沉、平滑或压平，笔触会写入场景历史。
      </template>
    </div>

    <n-collapse :default-expanded-names="['generate', 'brush']">
      <n-collapse-item title="程序化地形" name="generate">
        <div class="cfg-row">
          <span class="cfg-label">开始编辑</span>
          <n-switch
            :value="project.terrainEditing"
            size="small"
            @update:value="toggleEditing"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">种子</span>
          <n-input-number
            :value="terrain.seed"
            :min="0"
            :max="999999"
            size="small"
            @update:value="(value) => value !== null && patchTerrain({ seed: value }, '调整地形种子')"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">尺寸（米）</span>
          <n-input-number
            :value="terrain.size"
            :min="100"
            :max="8000"
            :step="50"
            size="small"
            @update:value="(value) => value !== null && patchTerrain({ size: value }, '调整地形尺寸')"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">高度落差</span>
          <n-slider
            :value="heightDraft"
            :min="0"
            :max="400"
            :step="5"
            @update:value="(value) => (heightDraft = value)"
            @dragend="commitHeightScale"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">平原范围</span>
          <n-slider
            :value="plainDraft"
            :min="0"
            :max="0.95"
            :step="0.05"
            @update:value="(value) => (plainDraft = value)"
            @dragend="commitPlainRatio"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">侵蚀强度</span>
          <n-slider
            :value="erosionDraft"
            :min="0"
            :max="1"
            :step="0.05"
            @update:value="(value) => (erosionDraft = value)"
            @dragend="commitErosion"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">网格精度</span>
          <n-input-number
            :value="terrain.segments"
            :min="32"
            :max="384"
            :step="32"
            size="small"
            @update:value="(value) => value !== null && patchTerrain({ segments: value }, '调整地形精度')"
          />
        </div>
        <div class="terrain-actions">
          <n-button size="small" @click="regenerate">随机种子</n-button>
          <n-button
            size="small"
            :disabled="terrain.strokes.length === 0"
            @click="clearStrokes"
          >
            清空笔触（{{ terrain.strokes.length }}）
          </n-button>
        </div>
      </n-collapse-item>

      <n-collapse-item title="刷子" name="brush">
        <div class="brush-modes">
          <n-button
            v-for="mode in brushModes"
            :key="mode.value"
            size="small"
            :type="ui.terrainBrush.mode === mode.value ? 'primary' : 'default'"
            @click="setBrushMode(mode.value)"
          >
            {{ mode.label }}
          </n-button>
        </div>
        <div class="cfg-row">
          <span class="cfg-label">半径</span>
          <n-slider
            :value="ui.terrainBrush.radius"
            :min="4"
            :max="200"
            :step="2"
            @update:value="(value) => ui.setTerrainBrush({ radius: value })"
          />
        </div>
        <div class="cfg-row">
          <span class="cfg-label">力度</span>
          <n-slider
            :value="ui.terrainBrush.strength"
            :min="0.05"
            :max="1"
            :step="0.05"
            @update:value="(value) => ui.setTerrainBrush({ strength: value })"
          />
        </div>
      </n-collapse-item>
    </n-collapse>
  </div>
</template>

<style scoped>
.terrain-panel {
  margin-bottom: 14px;
  padding-bottom: 12px;
  border-bottom: 1px solid #2b2b33;
}

.terrain-hint {
  margin-bottom: 10px;
  font-size: 11px;
  line-height: 1.6;
  color: #7d838d;
}

.terrain-actions {
  display: flex;
  gap: 6px;
  margin-top: 10px;
}

.brush-modes {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 6px;
  margin-bottom: 10px;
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
</style>