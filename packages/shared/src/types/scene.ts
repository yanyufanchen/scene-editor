export const SCENE_FORMAT_VERSION = 4;

export type Vec2 = { x: number; z: number };
export type Vec3 = { x: number; y: number; z: number };
export type AssetUri = string;

export type QualityLevel = 'high' | 'medium' | 'low';

/** 绘制路径的插值方式：直线折线 / 样条曲线。 */
export type PlotDrawMode = 'line' | 'curve';

export type ModelType =
  | 'box'
  | 'sphere'
  | 'cylinder'
  | 'cone'
  | 'plane'
  | 'tree'
  | 'road'
  | 'sidewalk'
  | 'water'
  | 'model'
  | 'fence'
  | 'pipe'
  | 'flowLine'
  | 'residential'
  | 'neoClassicalResidential'
  | 'commercialComplex'
  | 'mixedUseOffice'
  | 'vegetationTree'
  | 'vegetationShrub'
  | 'vegetationGrass'
  | 'loungeChair'
  | 'counter'
  | 'car'
  | 'hydrant'
  | 'streetlight'
  | 'trafficlight'
  | 'person'
  | 'trashcan';

/** 标绘标签风格类型：图标风格（带发光底板）、文字风格（带箭头的标题牌）。 */
export type LabelKind = 'icon' | 'text';

/**
 * 路网边线样式：公路与人行道不再分两套数据，统一为边线的样式类型，
 * 各自绑定一份剖面配置（宽度 / 车道 / 材质 / 厚度）。
 */
export type RoadEdgeStyle = 'ROAD_2LANE' | 'ROAD_4LANE' | 'SIDEWALK';

/** 路网节点：路段端点或路口，坐标为世界空间坐标（y 为地形高程）。 */
export interface RoadNetworkNode {
  id: string;
  x: number;
  y: number;
  z: number;
  /** 该节点是否由吸附既有路网生成（路口合并 / T 型接入）。 */
  snapped?: boolean;
}

/**
 * 路网边：两个节点之间的路段。
 *
 * `controls` 为空时是直线段；一个控制点对应二次贝塞尔（绘制交互中的
 * 「三点成段」）；多个控制点对应平滑样条（连续曲线）。
 */
export interface RoadNetworkSegment {
  id: string;
  from: string;
  to: string;
  controls?: Vec3[];
  /** 该段路宽（米）。 */
  width: number;
  /** 该段车道数。 */
  lanes: number;
  /** 边线样式：公路 / 人行道共用同一套拓扑，仅样式不同。 */
  style?: RoadEdgeStyle;
}

/**
 * 路网数据：节点 + 边的拓扑结构。
 *
 * 整场道路绘制沉淀为一个模型，`nodes` / `segments` 保存在模型的
 * `props.network` 中，几何由节点与边在渲染时重建，路口由节点自动生成。
 */
export interface RoadNetwork {
  /** 路网整体类型：'mixed' 表示公路与人行道共用的统一路网。 */
  kind: 'road' | 'sidewalk' | 'mixed';
  nodes: RoadNetworkNode[];
  segments: RoadNetworkSegment[];
}

export interface Transform {
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
}

export interface SceneModel {
  id: string;
  name: string;
  type: ModelType;
  visible: boolean;
  locked: boolean;
  transform: Transform;
  materialId: string | null;
  assetId: AssetUri | null;
  params: Record<string, number>;
  /** 标绘类模型（电子围栏 / 管道 / 流光路引）的采样点列（xz 平面）。 */
  points?: Vec2[];
  /** 标绘类模型引用的资源库 config id（决定贴图与配色）。 */
  resourceId?: string;
  /** 扩展属性（标签文本、样式等非数值型参数）。 */
  props?: Record<string, unknown>;
}

export const MATERIAL_TYPES = [
  'MeshStandardMaterial',
  'MeshPhysicalMaterial',
  'MeshPhongMaterial',
  'MeshLambertMaterial',
  'MeshBasicMaterial',
] as const;

export type MaterialType = (typeof MATERIAL_TYPES)[number];

export const MATERIAL_MAP_SLOTS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'bumpMap',
  'aoMap',
  'emissiveMap',
  'alphaMap',
] as const;

export type MaterialMapSlot = (typeof MATERIAL_MAP_SLOTS)[number];

export interface MaterialDefinition {
  type: MaterialType;
  color: string;
  roughness: number;
  metalness: number;
  opacity?: number;
  emissive?: string;
  wireframe?: boolean;
  flatShading?: boolean;
  maps: Partial<Record<MaterialMapSlot, AssetUri>>;
}

export interface SceneMaterial extends MaterialDefinition {
  id: string;
  name: string;
}

export interface SceneMeta {
  id: string;
  name: string;
  desc: string;
  createdAt: string;
  updatedAt: string;
  cover?: AssetUri;
}

export interface SceneSettings {
  worldSize: number;
  /** 右上角极坐标轴辅助控制器（ViewHelper）显隐。 */
  axesHelper: boolean;
  background: string;
  ambient: {
    color: string;
    intensity: number;
  };
  /**
   * 后处理体积雾（TSL 深度重建 + 指数高度雾）。
   *
   * density 为雾层基准高度处的消光系数，height 为雾层基准高度，
   * falloff 为高度衰减（每升高 1 米消光系数的指数衰减），start 为雾起始距离。
   */
  fog: {
    enabled: boolean;
    color: string;
    density: number;
    height: number;
    falloff: number;
    start: number;
  };
}

export interface SkySettings {
  /**
   * 天空渲染方式：
   *  - color    纯色天空
   *  - gradient 简单渐变天空
   *  - physical 物理大气天空（three.js SkyMesh，含程序化云层，太阳方位由 sun.timeOfDay 推导）
   */
  kind: 'color' | 'gradient' | 'physical';
  color: string;
  topColor: string;
  bottomColor: string;
}

export interface SunSettings {
  /** 一天中的时间（0~24 小时），天空与太阳方位由它推导，支持日夜循环。 */
  timeOfDay: number;
  /** 方位角（度）。timeOfDay 缺失时作为回退值使用。 */
  azimuth: number;
  elevation: number;
  intensity: number;
  color: string;
  shadow: boolean;
}

export interface CameraSettings {
  position: Vec3;
  target: Vec3;
  fov: number;
  near: number;
  far: number;
}

export interface ControlSettings {
  enableDamping: boolean;
  dampingFactor: number;
  minDistance: number;
  maxDistance: number;
  maxPolarAngle: number;
  zoomSpeed: number;
  rotateSpeed: number;
  panSpeed: number;
  autoRotate: boolean;
  autoRotateSpeed: number;
}

export type TonemappingKind = 'ACESFilmic' | 'Linear' | 'None';

export interface RendererSettings {
  quality: QualityLevel;
  exposure: number;
  tonemapping: TonemappingKind;
  shadowMapSize: number;
  antialias: boolean;
  pixelRatio: number;
}

export interface SceneGlobalConfig {
  scene: SceneSettings;
  sky: SkySettings;
  sun: SunSettings;
  camera: CameraSettings;
  controls: ControlSettings;
  renderer: RendererSettings;
}

/** 地形刷子模式：抬升 / 下沉 / 平滑 / 压平。 */
export type TerrainBrushMode = 'raise' | 'lower' | 'smooth' | 'flatten';

/** 地形刷子参数（编辑器 UI 与 SDK 共享，不写入场景文件）。 */
export interface TerrainBrushSettings {
  mode: TerrainBrushMode;
  /** 刷子半径，世界单位。 */
  radius: number;
  /** 力度，0~1。 */
  strength: number;
}

/** 单次落笔：一笔拖动会拆成多个间距均匀的落笔点，便于回放与撤销。 */
export interface TerrainStroke {
  mode: TerrainBrushMode;
  x: number;
  z: number;
  radius: number;
  strength: number;
  /** 压平模式的目标高度（取落笔起点的地表高度）。 */
  target?: number;
}

/** 地形状态：程序化生成参数 + 所有笔触，用于序列化与撤销重做。 */
export interface TerrainState {
  enabled: boolean;
  seed: number;
  /** 地形覆盖边长（世界单位）。 */
  size: number;
  /** 峰谷落差（世界单位）。 */
  heightScale: number;
  /** 侵蚀强度，越大山脊越锐利、谷底越平缓。 */
  erosion: number;
  /** 网格分段数，顶点数 = (segments + 1)²。 */
  segments: number;
  /**
   * 平原占比（0~0.95）：该比例的中央区域压平为平原，向四周边缘逐渐隆起成山体。
   * 0 表示不做平原化，整块地形都是自然起伏。
   */
  plainRatio: number;
  strokes: TerrainStroke[];
}

export interface SceneJSON {
  version: number;
  meta: SceneMeta;
  globalConfig: SceneGlobalConfig;
  models: SceneModel[];
  materials: SceneMaterial[];
  terrain?: TerrainState;
}

export type EditorToolId = 'select' | 'translate' | 'rotate' | 'scale' | 'terrain';

export interface EditorViewState {
  selection: string | null;
  tool: EditorToolId;
  camera: CameraSettings;
}