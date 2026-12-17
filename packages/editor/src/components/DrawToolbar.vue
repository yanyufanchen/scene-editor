<script setup lang="ts">
import { computed } from 'vue';
import { NSlider, NTooltip } from 'naive-ui';
import {
  DRAW_TOOL_DEFINITIONS,
  ROAD_STYLE_OPTIONS,
  type PlotDrawMode,
  type RoadEdgeStyle,
} from '@scene/shared';
import type { PlotDrawKind } from '@scene/sdk/editor';
import { useProjectStore } from '@/stores/project';
import { useUiStore } from '@/stores/ui';
import { message } from '@/services/notify';

const project = useProjectStore();
const ui = useUiStore();

const tools = DRAW_TOOL_DEFINITIONS;
const styles = ROAD_STYLE_OPTIONS;
const drawing = computed(() => ui.activePlot !== null);
const activeToolId = computed(() => (drawing.value ? ui.activeDrawTool : null));
const widthText = computed(() => ui.plotDrawWidth + ' 米');

/** 绘制模式：直线 / 曲线，只影响后续新增边线，已成型路段保持原样。 */
const modes: { value: PlotDrawMode; label: string; hint: string; icon: string[] }[] = [
  { value: 'line', label: '直线', hint: '两点成段，连续点击绘制折线路网', icon: ['M4 20 L20 4'] },
  { value: 'curve', label: '曲线', hint: '三点成段，第二个点为样条控制点', icon: ['M4 18 Q12 3 20 18'] },
];

/** 工具图标：24x24 视图内的描边路径，任意缩放下保持清晰。 */
const ICONS: Record<string, string[]> = {
  road: ['M6 20 L10 4', 'M18 20 L14 4', 'M12 18.5 V14.5', 'M12 11 V7'],
};

/** 边线样式卡片图标：公路按车道数画分隔线，人行道画铺装分缝。 */
const STYLE_ICONS: Record<RoadEdgeStyle, string[]> = {
  ROAD_2LANE: ['M4 4 L4 20', 'M20 4 L20 20', 'M12 6 V10', 'M12 14 V18'],
  ROAD_4LANE: ['M3 4 L3 20', 'M21 4 L21 20', 'M7.5 6 V18', 'M12 6 V18', 'M16.5 6 V18'],
  SIDEWALK: ['M3 15 H21', 'M3 20 H21', 'M6 15 V20', 'M10 15 V20', 'M14 15 V20', 'M18 15 V20'],
};

function iconPaths(tool: (typeof tools)[number]): string[] {
  return ICONS[tool.icon] ?? ICONS.road;
}

function styleIcons(style: RoadEdgeStyle): string[] {
  return STYLE_ICONS[style] ?? STYLE_ICONS.ROAD_2LANE;
}

/** 点击工具：再次点击同一工具即退出绘制，与城市天际线的道路工具交互一致。 */
function toggleTool(tool: (typeof tools)[number]) {
  if (drawing.value && ui.activeDrawTool === tool.id) {
    ui.cancelPlot();
    return;
  }
  ui.beginPlot(tool.modelType as PlotDrawKind, null, {
    toolId: tool.id,
    mode: 'line',
    style: ui.plotDrawStyle,
  });
  ui.setStatus(tool.label + '：点击第二个点成段，靠近已有路网节点会自动吸附，右键取消');
  message.info('已进入「' + tool.label + '」模式');
}

function setMode(mode: PlotDrawMode) {
  ui.setPlotDrawMode(mode);
}

function setStyle(style: RoadEdgeStyle) {
  ui.setPlotDrawStyle(style);
}

function setWidth(width: number) {
  ui.setPlotDrawWidth(width);
}
</script>

<template>
  <div class="draw-toolbar">
    <n-tooltip v-for="tool in tools" :key="tool.id" trigger="hover" placement="left">
      <template #trigger>
        <button
          class="draw-toolbar__tool"
          :class="{ 'draw-toolbar__tool--active': activeToolId === tool.id }"
          type="button"
          :disabled="!project.scene"
          @click="toggleTool(tool)"
        >
          <svg class="draw-toolbar__icon" viewBox="0 0 24 24" aria-hidden="true">
            <path v-for="d in iconPaths(tool)" :key="d" :d="d" />
          </svg>
        </button>
      </template>
      {{ tool.label }} · {{ tool.hint }}
    </n-tooltip>
  </div>

  <div v-if="drawing" class="draw-props">
    <div class="draw-props__group">
      <div class="draw-props__segmented">
        <n-tooltip v-for="mode in modes" :key="mode.value" trigger="hover" placement="top">
          <template #trigger>
            <button
              class="draw-props__mode"
              :class="{ 'draw-props__mode--active': ui.plotDrawMode === mode.value }"
              type="button"
              @click="setMode(mode.value)"
            >
              <svg class="draw-props__icon" viewBox="0 0 24 24" aria-hidden="true">
                <path v-for="d in mode.icon" :key="d" :d="d" />
              </svg>
            </button>
          </template>
          {{ mode.label }} · {{ mode.hint }}
        </n-tooltip>
      </div>
    </div>

    <span class="draw-props__divider" />

    <div class="draw-props__group">
      <div class="draw-props__cards">
        <n-tooltip
          v-for="style in styles"
          :key="style.style"
          trigger="hover"
          placement="top"
        >
          <template #trigger>
            <button
              class="draw-props__card"
              :class="{ 'draw-props__card--active': ui.plotDrawStyle === style.style }"
              type="button"
              @click="setStyle(style.style)"
            >
              <svg class="draw-props__icon" viewBox="0 0 24 24" aria-hidden="true">
                <path v-for="d in styleIcons(style.style)" :key="d" :d="d" />
              </svg>
            </button>
          </template>
          {{ style.hint }}
        </n-tooltip>
      </div>
    </div>

    <span class="draw-props__divider" />

    <div class="draw-props__group draw-props__group--width">
      <svg class="draw-props__icon" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M3 12 H21" />
        <path d="M7 8 L3 12 L7 16" />
        <path d="M17 8 L21 12 L17 16" />
      </svg>
      <n-slider
        class="draw-props__slider"
        :value="ui.plotDrawWidth"
        :min="1"
        :max="30"
        :step="0.5"
        :tooltip="false"
        @update:value="setWidth"
      />
      <span class="draw-props__value">{{ widthText }}</span>
    </div>
  </div>
</template>
<style scoped>
.draw-toolbar {
  position: absolute;
  top: 56px;
  right: 12px;
  z-index: 18;
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-height: 300px;
  padding: 6px;
  background: rgba(24, 24, 28, 0.92);
  border: 1px solid #2b2b33;
  border-radius: 8px;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35);
  backdrop-filter: blur(6px);
}

.draw-toolbar__tool {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  color: #d5d8dd;
  background: #232329;
  border: 1px solid #2f2f38;
  border-radius: 6px;
  cursor: pointer;
}

.draw-toolbar__tool:hover:not(:disabled) {
  background: #2c2c34;
}

.draw-toolbar__tool:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}

.draw-toolbar__tool--active {
  color: #fff;
  background: #1f4a75;
  border-color: #4dabf7;
}

.draw-toolbar__icon {
  width: 22px;
  height: 22px;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  fill: none;
}

.draw-props {
  position: absolute;
  bottom: 18px;
  left: 50%;
  z-index: 18;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 10px;
  color: #d5d8dd;
  background: rgba(24, 24, 28, 0.92);
  border: 1px solid #2b2b33;
  border-radius: 8px;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35);
  transform: translateX(-50%);
  backdrop-filter: blur(6px);
}

.draw-props__group {
  display: flex;
  align-items: center;
  gap: 6px;
}

.draw-props__group--width {
  min-width: 170px;
}

.draw-props__divider {
  width: 1px;
  height: 24px;
  background: #2f2f38;
}

.draw-props__segmented {
  display: flex;
  overflow: hidden;
  border: 1px solid #2f2f38;
  border-radius: 6px;
}

.draw-props__mode {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 28px;
  color: #d5d8dd;
  background: #232329;
  border: none;
  cursor: pointer;
}

.draw-props__mode:hover {
  background: #2c2c34;
}

.draw-props__mode--active {
  color: #fff;
  background: #1f4a75;
}

.draw-props__cards {
  display: flex;
  gap: 6px;
}

.draw-props__card {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 28px;
  color: #d5d8dd;
  background: #232329;
  border: 1px solid #2f2f38;
  border-radius: 6px;
  cursor: pointer;
}

.draw-props__card:hover {
  background: #2c2c34;
}

.draw-props__card--active {
  color: #fff;
  background: #1f4a75;
  border-color: #4dabf7;
}

.draw-props__icon {
  width: 18px;
  height: 18px;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  fill: none;
}

.draw-props__slider {
  flex: 1;
}

.draw-props__value {
  min-width: 42px;
  font-size: 12px;
  line-height: 1;
  text-align: right;
}

</style>