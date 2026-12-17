import { acceptHMRUpdate, defineStore } from 'pinia';
import type { PlotDrawKind, PlotDrawSegment } from '@scene/sdk/editor';
import type { LabelOptions } from '@scene/sdk/view';
import {
  roadProfileOf,
  type PlotDrawMode,
  type RenderStatsPayload,
  type RoadEdgeStyle,
  type TerrainBrushSettings,
} from '@scene/shared';
import { useProjectStore } from '@/stores/project';

const EMPTY_STATS: RenderStatsPayload = {
  fps: 0,
  drawCalls: 0,
  triangles: 0,
  geometries: 0,
  textures: 0,
};

export const useUiStore = defineStore('ui', {
  state: () => ({
    stats: EMPTY_STATS as RenderStatsPayload,
    busy: false,
    statusText: '',
    loadingText: '',
    activePlot: null as PlotDrawKind | null,
    /** 当前绘制所使用的资源 config id（决定贴图与配色）。 */
    pendingPlotResourceId: null as string | null,
    /** 当前绘制工具 id（画布右侧绘制工具条高亮用）。 */
    activeDrawTool: null as string | null,
    /** 绘制插值模式：直线折线 / 样条曲线。 */
    plotDrawMode: 'curve' as PlotDrawMode,
    /** 绘制宽度（米），道路与人行道按该值生成路面。 */
    plotDrawWidth: 8,
    plotDrawStyle: 'ROAD_2LANE' as RoadEdgeStyle,
    pendingLabel: null as LabelOptions | null,
    /** 地形刷子参数（纯 UI 状态，不进入场景文件与历史）。 */
    terrainBrush: { mode: 'raise', radius: 24, strength: 0.5 } as TerrainBrushSettings,
  }),
  getters: {
    loading: (state) => state.loadingText !== '',
  },
  actions: {
    setStats(stats: RenderStatsPayload) {
      this.stats = stats;
    },
    setBusy(busy: boolean) {
      this.busy = busy;
    },
    setStatus(text: string) {
      this.statusText = text;
    },
    setLoadingText(text: string) {
      this.loadingText = text;
    },
    beginPlot(
      kind: PlotDrawKind,
      resourceId: string | null = null,
      options: { toolId?: string; mode?: PlotDrawMode; width?: number; style?: RoadEdgeStyle } = {},
    ) {
      this.activePlot = kind;
      this.pendingPlotResourceId = resourceId;
      this.pendingLabel = null;
      this.activeDrawTool = options.toolId ?? null;
      // 每次进入绘制都回到直线模式（城市天际线的道路工具默认行为）
      this.plotDrawMode = options.mode ?? 'line';
      const style = options.style ?? 'ROAD_2LANE';
      this.plotDrawStyle = style;
      this.plotDrawWidth = options.width ?? roadProfileOf(style).width;
    },
    endPlot() {
      this.activePlot = null;
      this.pendingPlotResourceId = null;
      this.activeDrawTool = null;
    },
    setPlotDrawMode(mode: PlotDrawMode) {
      this.plotDrawMode = mode;
    },
    setPlotDrawWidth(width: number) {
      this.plotDrawWidth = width;
    },
    /** 切换边线样式：路宽随剖面默认值一起切换，公路与人行道共用同一路网。 */
    setPlotDrawStyle(style: RoadEdgeStyle) {
      this.plotDrawStyle = style;
      this.plotDrawWidth = roadProfileOf(style).width;
    },
    /**
     * 提交一段成型路段：整场道路绘制沉淀为单个路网模型。
     *
     * 道路 / 人行道走节点 + 边拓扑，落点接上既有节点时并入同一路网并
     * 自动生成路口；其余标绘（围栏、管道、流光路引）仍逐段独立成型。
     * 绘制不中断，继续以落点为起点等待下一段。
     */
    commitPlotSegment(segment: PlotDrawSegment) {
      const project = useProjectStore();
      if (!project.scene) return;
      if (segment.type === 'road' || segment.type === 'sidewalk') {
        project.commitPlotSegment(segment, this.pendingPlotResourceId, this.plotDrawStyle);
      } else {
        project.addPlotModel(segment.type, segment.points, undefined, this.pendingPlotResourceId, {
          drawMode: segment.mode,
          width: segment.width,
          jointStart: segment.jointStart,
          jointEnd: segment.jointEnd,
        });
      }
      this.setStatus(
        `已创建${roadProfileOf(this.plotDrawStyle).label}路段，继续点击绘制下一段，右键取消`,
      );
    },
    /** 取消绘制：丢弃当前路径并清理预览。 */
    cancelPlot() {
      useProjectStore().scene?.cancelPlotDraw();
      this.endPlot();
      this.setStatus('');
    },
    beginLabelPlacement(options: LabelOptions) {
      this.pendingLabel = { ...options };
      this.activePlot = null;
      this.pendingPlotResourceId = null;
    },
    cancelLabelPlacement() {
      this.pendingLabel = null;
    },
    setTerrainBrush(patch: Partial<TerrainBrushSettings>) {
      this.terrainBrush = { ...this.terrainBrush, ...patch };
    },
  },
});

// 开发态热更新：Pinia store 需显式接管 HMR，否则旧实例会丢失新增的 action
if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useUiStore, import.meta.hot));
}
