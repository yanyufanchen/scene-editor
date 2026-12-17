/**
 * 道路剖面配置（RoadProfile）。
 *
 * 公路与人行道不再是两套隔离的绘制流程：统一路网的每条边线按 style
 * 读取对应剖面，由同一套剖面扫掠器生成带状几何体（顶面 + 路缘石 + 侧壁）。
 * 新增道路类型只需在此追加一条剖面配置，无需改动节点 / 边线核心逻辑。
 */
import type { ModelType, RoadEdgeStyle } from './types/scene';

/** 顶面铺装类型：沥青（公路）或混凝土（人行道）。 */
export type RoadSurfaceKind = 'asphalt' | 'concrete';

/**
 * 公路自带的人行道剖面（城市天际线式的两侧抬高人行道）。
 *
 * 公路剖面挂上这一段后，剖面扫掠器会在公路两侧同时生成抬高的人行道带、
 * 内侧路缘石与外侧挡墙，并按 `lightSpacing` 沿人行道布置路灯。
 */
export interface RoadSidewalkProfile {
  /** 人行道宽度（米）。 */
  width: number;
  /** 人行道顶面相对公路面的抬升高度（米）。 */
  height: number;
  /** 人行道内侧路缘石宽度（米）。 */
  curbWidth: number;
  /** 人行道外侧挡墙向下的厚度（米）。 */
  thickness: number;
  /** 路灯间距（米），0 表示不生成路灯。 */
  lightSpacing: number;
}

export interface RoadProfile {
  /** 边线样式枚举，与 RoadNetworkSegment.style 对应。 */
  style: RoadEdgeStyle;
  /** 辅助工具栏卡片文案。 */
  label: string;
  /** 卡片 hover 提示。 */
  hint: string;
  /** 顶面铺装类型，决定材质。 */
  surface: RoadSurfaceKind;
  /** 默认宽度（米）。 */
  width: number;
  /** 车道数（人行道为 0，不画车道标线）。 */
  lanes: number;
  /** 顶面相对地形的高程（人行道板体抬升，公路为 0）。 */
  topHeight: number;
  /** 顶面额外抬升，避免与地形共面产生 Z-fighting。 */
  lift: number;
  /** 路缘石宽度（0 表示无路缘石）。 */
  curbWidth: number;
  /** 侧壁向下延伸的厚度，使路面与地形之间存在固定高差。 */
  thickness: number;
  /** 自带的人行道剖面（null 表示纯路面 / 独立人行道板）。 */
  sidewalk: RoadSidewalkProfile | null;
}

export const ROAD_PROFILES: Record<RoadEdgeStyle, RoadProfile> = {
  ROAD_2LANE: {
    style: 'ROAD_2LANE',
    label: '双车道公路',
    hint: '2 车道沥青路面，自带人行道与路灯，自动生成路口与斑马线',
    surface: 'asphalt',
    width: 8,
    lanes: 2,
    topHeight: 0,
    lift: 0.03,
    curbWidth: 0,
    thickness: 0.12,
    sidewalk: { width: 2, height: 0.15, curbWidth: 0.14, thickness: 0.24, lightSpacing: 18 },
  },
  ROAD_4LANE: {
    style: 'ROAD_4LANE',
    label: '四车道公路',
    hint: '4 车道沥青路面，自带人行道与路灯，路口按入射路段自动重建',
    surface: 'asphalt',
    width: 14,
    lanes: 4,
    topHeight: 0,
    lift: 0.03,
    curbWidth: 0,
    thickness: 0.12,
    sidewalk: { width: 2.4, height: 0.15, curbWidth: 0.16, thickness: 0.26, lightSpacing: 22 },
  },
  SIDEWALK: {
    style: 'SIDEWALK',
    label: '人行道',
    hint: '混凝土铺装 + 路缘石，可 T 型接入公路',
    surface: 'concrete',
    width: 3,
    lanes: 0,
    topHeight: 0.15,
    lift: 0,
    curbWidth: 0.13,
    thickness: 0.21,
    sidewalk: null,
  },
};

/** 辅助工具栏右侧卡片顺序。 */
export const ROAD_STYLE_OPTIONS: RoadProfile[] = [
  ROAD_PROFILES.ROAD_2LANE,
  ROAD_PROFILES.ROAD_4LANE,
  ROAD_PROFILES.SIDEWALK,
];

/** 读取剖面：未知样式回退到双车道公路。 */
export function roadProfileOf(style: RoadEdgeStyle | null | undefined): RoadProfile {
  if (style && ROAD_PROFILES[style]) return ROAD_PROFILES[style];
  return ROAD_PROFILES.ROAD_2LANE;
}

/** 旧版路网（只有整体 kind）对应的边线样式。 */
export function roadStyleOfKind(
  kind: 'road' | 'sidewalk' | 'mixed' | null | undefined,
): RoadEdgeStyle {
  return kind === 'sidewalk' ? 'SIDEWALK' : 'ROAD_2LANE';
}

/** 场景模型类型对应的边线样式（历史逐段模型升级用）。 */
export function roadStyleOfModelType(modelType: ModelType | null | undefined): RoadEdgeStyle {
  return modelType === 'sidewalk' ? 'SIDEWALK' : 'ROAD_2LANE';
}

/**
 * 资源 config 可覆盖的剖面字段。
 *
 * 道路样式不再散落在组件里：资源 config 只需声明 roadStyle，
 * 再用 profile 覆盖具体尺寸，几何统一由路网剖面扫掠器生成。
 */
export interface RoadProfileOverride {
  surface?: RoadSurfaceKind;
  width?: number;
  lanes?: number;
  topHeight?: number;
  lift?: number;
  curbWidth?: number;
  thickness?: number;
  /** 覆盖自带人行道；传 null 表示去掉自带人行道。 */
  sidewalk?: RoadSidewalkProfile | null;
}

/** 资源 config 中与道路剖面相关的字段。 */
export interface RoadProfileConfigLike {
  type?: string | null;
  roadStyle?: RoadEdgeStyle | null;
  profile?: RoadProfileOverride | null;
  params?: Record<string, string | number>;
}

/** 读取 config 中某个数值字段（缺失或非法时返回 undefined）。 */
function configNumber(
  source: Record<string, string | number> | null | undefined,
  key: string,
): number | undefined {
  const value = source?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/**
 * 由资源 config 解析剖面：roadStyle 给出默认值，profile 与 params 依次覆盖。
 *
 * 这样新增一种道路样式只需在 configJson 中声明 roadStyle + profile，
 * 无需再新增组件类。
 */
export function roadProfileFromConfig(config: RoadProfileConfigLike): RoadProfile {
  const style: RoadEdgeStyle =
    config.roadStyle ?? (config.type === 'Sidewalk' ? 'SIDEWALK' : 'ROAD_2LANE');
  const profile: RoadProfile = { ...roadProfileOf(style) };
  const override = config.profile;
  if (override) {
    if (override.surface) profile.surface = override.surface;
    if (override.width !== undefined && override.width > 0) profile.width = override.width;
    if (override.lanes !== undefined && override.lanes >= 0) profile.lanes = override.lanes;
    if (override.topHeight !== undefined) profile.topHeight = override.topHeight;
    if (override.lift !== undefined && override.lift >= 0) profile.lift = override.lift;
    if (override.curbWidth !== undefined && override.curbWidth >= 0) profile.curbWidth = override.curbWidth;
    if (override.thickness !== undefined && override.thickness > 0) profile.thickness = override.thickness;
    if (override.sidewalk !== undefined) profile.sidewalk = override.sidewalk;
  }
  const params = config.params;
  const paramWidth = configNumber(params, 'width');
  if (paramWidth !== undefined && paramWidth > 0) profile.width = paramWidth;
  const paramLanes = configNumber(params, 'lanes');
  if (paramLanes !== undefined && paramLanes >= 0) profile.lanes = Math.round(paramLanes);
  const paramHeight = configNumber(params, 'height');
  if (paramHeight !== undefined && paramHeight >= 0) profile.topHeight = paramHeight;
  const paramCurb = configNumber(params, 'curbWidth');
  if (paramCurb !== undefined && paramCurb >= 0) profile.curbWidth = paramCurb;
  const paramThickness = configNumber(params, 'thickness');
  if (paramThickness !== undefined && paramThickness > 0) profile.thickness = paramThickness;
  return profile;
}