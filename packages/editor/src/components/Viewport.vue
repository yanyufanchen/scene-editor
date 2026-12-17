<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { SceneSDK } from '@scene/sdk/editor';
import { Label } from '@scene/sdk/view';
import { createId, deepCloneJson, type TerrainState } from '@scene/shared';
import { useProjectStore } from '@/stores/project';
import { useUiStore } from '@/stores/ui';
import { assetResolver } from '@/services/assets';
import { message } from '@/services/notify';
import { hasDragPayload, readDragPayload } from '@/services/drag';

const host = ref<HTMLDivElement | null>(null);
const project = useProjectStore();
const ui = useUiStore();

let scene: SceneSDK | null = null;
let unsubscribes: (() => void)[] = [];
let stopPlotWatch: (() => void) | null = null;
let stopPlotOptionWatch: (() => void) | null = null;
let stopBrushWatch: (() => void) | null = null;
let terrainStrokeBefore: TerrainState | null = null;
let pointerId = -1;

onMounted(() => {
  if (!host.value) return;
  scene = new SceneSDK({
    container: host.value,
    mode: 'editor',
    quality: project.json.globalConfig.renderer.quality,
    assets: assetResolver,
    assetIndex: project.assetIndex,
  });
  bindEvents(scene);
  project.attachScene(scene);
  stopPlotWatch = watch(
    () => ui.activePlot,
    (kind) => {
      if (!scene) return;
      if (kind) {
        scene.beginPlotDraw(kind, {
          mode: ui.plotDrawMode,
          width: ui.plotDrawWidth,
          style: ui.plotDrawStyle,
        });
      } else scene.cancelPlotDraw();
    },
    { immediate: true },
  );
  // 直线 / 曲线、路宽与边线样式切换实时同步到 SDK 的绘制预览
  stopPlotOptionWatch = watch(
    () => [ui.plotDrawMode, ui.plotDrawWidth, ui.plotDrawStyle] as const,
    ([mode, width, style]) => {
      if (!scene) return;
      scene.setPlotDrawMode(mode);
      scene.setPlotDrawWidth(width);
      scene.setPlotDrawStyle(style);
    },
  );
  scene.terrainBrush.mode = ui.terrainBrush.mode;
  scene.terrainBrush.radius = ui.terrainBrush.radius;
  scene.terrainBrush.strength = ui.terrainBrush.strength;
  stopBrushWatch = watch(
    () => ui.terrainBrush,
    (brush) => {
      if (!scene) return;
      Object.assign(scene.terrainBrush, brush);
    },
    { deep: true },
  );
  window.addEventListener('keydown', onKeydown);
});

onBeforeUnmount(() => {
  stopPlotWatch?.();
  stopPlotWatch = null;
  stopPlotOptionWatch?.();
  stopPlotOptionWatch = null;
  stopBrushWatch?.();
  stopBrushWatch = null;
  window.removeEventListener('keydown', onKeydown);
  unsubscribes.forEach((off) => off());
  unsubscribes = [];
  project.detachScene();
  try {
    scene?.dispose();
  } catch (error) {
    console.warn('场景资源释放失败', error);
  }
  scene = null;
});

function bindEvents(sdk: SceneSDK) {
  unsubscribes.push(
    sdk.on('render:stats', (stats) => ui.setStats(stats)),
    sdk.on('selection:changed', ({ id }) => project.setSelectionFromScene(id)),
    // 视口内旋转/平移/缩放后，属性面板的相机参数需要跟着实时变化。
    sdk.on('camera:changed', (camera) => project.syncCameraFromScene(camera)),
    sdk.on('transform:changed', ({ id, transform, before, phase }) => {
      if (phase === 'drag') project.previewTransform(id, transform);
      else project.recordTransform(id, before, transform);
    }),
    sdk.on('load:progress', ({ loaded, total }) => {
      ui.setLoadingText(total ? `加载中 ${loaded}/${total}` : '加载中');
    }),
    sdk.on('load:done', (report) => {
      ui.setLoadingText('');
      ui.setStatus(`模型 ${report.models} · 材质 ${report.materials}`);
      report.errors.forEach((error) => message.warning(`${error.assetId}：${error.reason}`));
    }),
    sdk.on('load:error', ({ assetId, reason }) => message.warning(`${assetId}：${reason}`)),
  );
}

function onPointerDown(event: PointerEvent) {
  if (!scene || event.button !== 0) return;

  if (ui.pendingLabel) {
    placeLabel(event.clientX, event.clientY);
    return;
  }

  if (ui.activePlot) {
    const point = scene.screenToGround(event.clientX, event.clientY);
    if (!point) return;
    // 每段落点成型即写入场景，绘制不中断，继续等待下一段
    const segment = scene.plotDrawPoint(point);
    if (segment) {
      ui.commitPlotSegment(segment);
      return;
    }
    ui.setStatus(`已落第 ${scene.plotDrawPointCount} 个点，继续点击绘制，右键取消`);
    return;
  }

  if (project.activeTool === 'terrain') {
    beginTerrainStroke(event);
    return;
  }

  if (project.activeTool !== 'select') return;
  project.setSelection(scene.pick(event.clientX, event.clientY));
}

function onPointerMove(event: PointerEvent) {
  if (!scene) return;
  if (terrainStrokeBefore) {
    scene.continueTerrainPaint(event.clientX, event.clientY);
    return;
  }
  // 绘制中：鼠标悬停点接在路径末尾，实时预览橡皮筋路段（贴合地形）
  if (ui.activePlot) {
    scene.setPlotDrawHover(scene.screenToGround(event.clientX, event.clientY));
    return;
  }
  if (project.activeTool === 'terrain') {
    scene.updateTerrainCursor(event.clientX, event.clientY);
  }
}

function onPointerUp() {
  if (!scene || !terrainStrokeBefore) return;
  const before = terrainStrokeBefore;
  terrainStrokeBefore = null;
  if (pointerId >= 0) {
    if (host.value?.hasPointerCapture?.(pointerId)) {
      host.value.releasePointerCapture(pointerId);
    }
    pointerId = -1;
  }
  const after = scene.endTerrainPaint();
  if (!after) return;
  if (after.strokes.length === before.strokes.length) return;
  project.recordTerrainStroke(before, after);
}

function beginTerrainStroke(event: PointerEvent) {
  if (!scene) return;
  if (!project.terrain.enabled) {
    message.info('地形当前不可见，请先在元素列表中打开地形显示');
    return;
  }
  const before = deepCloneJson(project.terrain);
  if (!scene.beginTerrainPaint(event.clientX, event.clientY)) return;
  terrainStrokeBefore = before;
  pointerId = event.pointerId;
  host.value?.setPointerCapture?.(event.pointerId);
}

function onPointerLeave() {
  if (terrainStrokeBefore || !scene) return;
  if (ui.activePlot) {
    scene.setPlotDrawHover(null);
    return;
  }
  if (project.activeTool === 'terrain') {
    scene.terrain.updateCursor(null, scene.terrainBrush.radius);
  }
}

function onDoubleClick(event: MouseEvent) {
  if (!scene) return;
  if (ui.activePlot) return;
  // 地形编辑中双击属于刷子操作，不切换选中对象，避免误退出编辑模式。
  if (project.activeTool === 'terrain') return;
  const id = scene.pick(event.clientX, event.clientY);
  if (!id) return;
  project.setSelection(id);
  scene.focus({ id });
}

function placeLabel(clientX: number, clientY: number) {
  if (!scene || !ui.pendingLabel) return;
  const point = scene.screenToGround(clientX, clientY) ?? { x: 0, y: 0, z: 0 };
  const label = new Label({
    ...ui.pendingLabel,
    id: createId('label'),
    position: { x: point.x, y: point.y, z: point.z },
  });
  scene.addLabel(label);
  const name = label.name;
  ui.cancelLabelPlacement();
  ui.setStatus(`已添加标签「${name}」`);
}

function cancelPlot() {
  ui.cancelPlot();
}

/** 右键结束本次绘制：与城市天际线的道路工具一致，无需确认按钮。 */
function onContextMenu() {
  if (!ui.activePlot) return;
  cancelPlot();
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    if (ui.activePlot) {
      cancelPlot();
    } else if (ui.pendingLabel) {
      ui.cancelLabelPlacement();
      ui.setStatus('');
    }
  }
}

function onDragOver(event: DragEvent) {
  if (!hasDragPayload(event)) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
}

function onDrop(event: DragEvent) {
  const payload = readDragPayload(event);
  if (!payload || !scene) return;
  event.preventDefault();

  if (payload.kind === 'scene-material') {
    const targetId = scene.pick(event.clientX, event.clientY);
    if (!targetId) {
      message.info('请将材质拖放到场景中的模型上');
      return;
    }
    project.assignMaterial(targetId, payload.id);
    message.success(`已将材质「${payload.name}」指定给模型`);
    return;
  }

  const point = scene.screenToGround(event.clientX, event.clientY) ?? { x: 0, y: 0, z: 0 };

  if (payload.kind === 'builtin-model') {
    if (payload.resourceId) {
      project.addModelFromResource(payload.resourceId, point);
    } else {
      project.addModelFromType(payload.type, point);
    }
    message.success(`已添加${payload.name}`);
    return;
  }

  if (payload.kind === 'asset-model') {
    const asset = project.assetIndex.find((item) => item.uri === payload.uri);
    if (!asset) return;
    project.addModelFromAsset(asset, point);
    message.success(`已添加模型：${asset.name}`);
    return;
  }

  const targetId = scene.pick(event.clientX, event.clientY);
  if (targetId) {
    project.addMaterialInstanceToModel(targetId, payload.definition, `${payload.name} 副本`);
    message.success('已为该模型实例化新材质');
    return;
  }

  project.addModelFromType('box', point);
  const created = project.selectionId;
  if (created) {
    project.addMaterialInstanceToModel(created, payload.definition, `${payload.name} 副本`);
    message.success('已新建模型并应用材质');
  }
}
</script>

<template>
  <div
    ref="host"
    class="viewport"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
    @pointerleave="onPointerLeave"
    @dblclick="onDoubleClick"
    @dragover="onDragOver"
    @drop="onDrop"
    @contextmenu.prevent="onContextMenu"
  />
</template>