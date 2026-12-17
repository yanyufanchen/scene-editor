/**
 * 资源库 config 数据结构。
 *
 * 一种资源由一份 config 完整描述：`type` 决定使用的参数模型组件，
 * `assetsTexture` / `nodeTexture` 决定贴图来源，`params` 决定几何尺寸
 * 与配色。新增资源时只需追加 config（或 JSON），无需新增代码。
 */
import type { RoadProfileOverride } from '../roadProfile';
import type { MaterialDefinition, ModelType, RoadEdgeStyle } from './scene';

/** 参数模型组件类型（每种类型对应 SDK 中的一个组件类）。 */
export type ParametricComponentType =
  | 'Residential'
  | 'NeoClassicalResidential'
  | 'CommercialComplex'
  | 'MixedUseOffice'
  | 'Fence'
  | 'Pipe'
  | 'FlowLine'
  | 'Road'
  | 'Sidewalk'
  | 'VegetationTree'
  | 'VegetationShrub'
  | 'VegetationGrass'
  | 'LabelIcon'
  | 'LabelText'
  | 'LoungeChair'
  | 'Counter'
  | 'Car'
  | 'Hydrant'
  | 'Streetlight'
  | 'Trafficlight'
  | 'Person'
  | 'Trashcan';

/** 建筑类组件类型（参数化建筑体量与立面）。 */
export const BUILDING_COMPONENT_TYPES: ParametricComponentType[] = [
  'Residential',
  'NeoClassicalResidential',
  'CommercialComplex',
  'MixedUseOffice',
];

/** 标绘类组件类型（需要点列绘制）。 */
export const PLOT_COMPONENT_TYPES: ParametricComponentType[] = [
  'Fence',
  'Pipe',
  'FlowLine',
  'Road',
  'Sidewalk',
];

/** 标签类组件类型。 */
export const LABEL_COMPONENT_TYPES: ParametricComponentType[] = ['LabelIcon', 'LabelText'];

/** 植被类组件类型（树木 / 灌木 / 草坪）。 */
export const VEGETATION_COMPONENT_TYPES: ParametricComponentType[] = [
  'VegetationTree',
  'VegetationShrub',
  'VegetationGrass',
];

/** 家具类组件类型（躺椅 / 柜台 / 汽车 / 消防栓 / 路灯 / 信号灯 / 行人 / 垃圾桶等可复用配景家具）。 */
export const FURNITURE_COMPONENT_TYPES: ParametricComponentType[] = [
  'LoungeChair',
  'Counter',
  'Car',
  'Hydrant',
  'Streetlight',
  'Trafficlight',
  'Person',
  'Trashcan',
];

/** 组件类型到场景模型类型的映射（标签不属于场景模型）。 */
export const COMPONENT_MODEL_TYPE: Record<ParametricComponentType, ModelType | null> = {
  Residential: 'residential',
  NeoClassicalResidential: 'neoClassicalResidential',
  CommercialComplex: 'commercialComplex',
  MixedUseOffice: 'mixedUseOffice',
  Fence: 'fence',
  Pipe: 'pipe',
  FlowLine: 'flowLine',
  Road: 'road',
  Sidewalk: 'sidewalk',
  VegetationTree: 'vegetationTree',
  VegetationShrub: 'vegetationShrub',
  VegetationGrass: 'vegetationGrass',
  LabelIcon: null,
  LabelText: null,
  LoungeChair: 'loungeChair',
  Counter: 'counter',
  Car: 'car',
  Hydrant: 'hydrant',
  Streetlight: 'streetlight',
  Trafficlight: 'trafficlight',
  Person: 'person',
  Trashcan: 'trashcan',
};

/** 程序贴图（nodeTexture）预设。 */
export interface NodeTexturePresetConfig {
  /** 预设 id，被 config.nodeTexture 引用。 */
  id: string;
  /** 预设显示名。 */
  name: string;
  /** 贴图生成算法标识，对应 SDK 内的贴图工厂。 */
  kind: string;
  /** 适用组件类型。 */
  appliesTo: ParametricComponentType[];
}

/** 一份资源 config。 */
export interface BuiltinResourceConfig {
  id: string;
  name: string;
  type: ParametricComponentType;
  category: string;
  /** 外部纹理贴图（资产库 uri），优先于 nodeTexture。 */
  assetsTexture: string | null;
  /** 程序贴图预设 id；也可直接填写 png / asset uri。 */
  nodeTexture: string | null;
  /** 组件参数：颜色、几何尺寸、标签文案等。 */
  params: Record<string, string | number>;
  /** 道路 / 人行道资源的边线样式：几何统一由路网剖面扫掠器生成。 */
  roadStyle?: RoadEdgeStyle | null;
  /** 剖面覆盖值：configJson 维护道路样式尺寸的入口。 */
  profile?: RoadProfileOverride | null;
}

/** 资源库条目的数据来源类型。 */
export type LibrarySourceType =
  | 'builtinModel'
  | 'modelResource'
  | 'plotResource'
  | 'material'
  | 'label';

/** 资源库三级分类（分组）配置。 */
export interface LibraryGroupConfig {
  /** 分组 id，作为三级分类的 key。 */
  id: string;
  /** 分组显示名。 */
  name: string;
  /** 分组内的资源来源。 */
  source: LibrarySourceType;
  /** `builtinModel` 来源：按模型分组过滤（基础几何体 / 参数化模型）。 */
  group?: string;
  /** `plotResource` / `modelResource` 来源：按模型类型过滤。 */
  modelType?: string;
  /** `modelResource` 来源：按资源 category 过滤（建筑 / 植被）。 */
  category?: string;
  /** 自动细分：按资源的某个字段把一个分组展开成多个三级分类。 */
  subdivideBy?: 'category' | 'modelType';
}

/** 资源库二级分类（资源页签）配置。 */
export interface LibraryTabConfig {
  /** 页签 id。 */
  id: string;
  /** 页签显示名。 */
  name: string;
  /** 该页签无内容时的占位说明。 */
  placeholder?: string;
  /** 三级分类；为空表示该页签没有更细的分类。 */
  groups?: LibraryGroupConfig[];
  /** 展示该页签的界面；缺省表示全部界面都展示。 */
  panels?: ('panel' | 'manager')[];
}

/** 内置材质 config。 */
export interface BuiltinMaterialConfig {
  id: string;
  name: string;
  category: string;
  definition: MaterialDefinition;
}

/** 资源库 config 文件（JSON）结构。 */
export interface ResourceCatalogJSON {
  version: number;
  /** 资源库分类结构：页签与三级分类，由 JSON 驱动界面生成。 */
  library?: LibraryTabConfig[];
  /** 内置材质清单。 */
  materials?: BuiltinMaterialConfig[];
  textures: NodeTexturePresetConfig[];
  resources: BuiltinResourceConfig[];
}