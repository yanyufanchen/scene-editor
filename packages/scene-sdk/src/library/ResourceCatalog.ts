/**
 * 资源库 config 目录。
 *
 * 资源以 JSON config 描述，`ResourceCatalog` 负责：按类型检索资源、
 * 解析贴图（外部 png / 程序贴图预设）、驱动参数模型组件构建对象。
 * 扩充资源库时只需在 `resources/builtinResources.json` 中新增 config。
 */
import * as THREE from 'three';
import {
  COMPONENT_MODEL_TYPE,
  type BuiltinMaterialConfig,
  type BuiltinResourceConfig,
  type LibraryTabConfig,
  type ModelType,
  type NodeTexturePresetConfig,
  type ParametricComponentType,
  type PlotDrawMode,
  type ResourceCatalogJSON,
  type Vec2,
} from '@scene/shared';
import {
  createParametricComponent,
  LabelComponent,
  type ParametricBuildContext,
} from '../components/parametric';
import { createNodeTexture } from '../components/utils/plotTextures';
import { buildRoadPlotObject } from '../components/road/roadPlotBuilder';
import { Label } from './Label';
import catalogData from '../resources/builtinResources.json';

/** 资源未配置颜色时的兜底主色。 */
const FALLBACK_COLOR = '#4fd1ff';

export interface ResourceBuildOptions {
  points?: Vec2[];
  /** 覆盖 config 中的主色（场景内以模型材质颜色为准）。 */
  color?: string;
  roughness?: number;
  metalness?: number;
  /** 已加载的外部贴图；传入时优先于 config 的贴图解析。 */
  texture?: THREE.Texture | null;
  /** 地形高度采样：道路 / 人行道按路径贴合地形。 */
  sampleHeight?: ((x: number, z: number) => number) | null;
  /** 绘制模式（直线 / 曲线），来自模型 props。 */
  drawMode?: PlotDrawMode;
  /** 起点焊接外延量（米），来自模型 props。 */
  jointStart?: number;
  /** 终点焊接外延量（米），来自模型 props。 */
  jointEnd?: number;
}

export class ResourceCatalog {
  readonly version: number;
  readonly textures: NodeTexturePresetConfig[];
  readonly resources: BuiltinResourceConfig[];
  /** 资源库分类结构：页签与三级分类，由 JSON 驱动界面生成。 */
  readonly libraryTabs: LibraryTabConfig[];
  /** 内置材质清单（JSON 中的 materials）。 */
  readonly builtinMaterials: BuiltinMaterialConfig[];

  constructor(data: ResourceCatalogJSON) {
    this.version = data.version;
    this.textures = data.textures ?? [];
    this.resources = data.resources ?? [];
    this.libraryTabs = data.library ?? [];
    this.builtinMaterials = data.materials ?? [];
  }

  /** 按组件类型筛选资源；不传类型则返回全部。 */
  list(type?: ParametricComponentType): BuiltinResourceConfig[] {
    return type ? this.resources.filter((item) => item.type === type) : this.resources;
  }

  get(id: string): BuiltinResourceConfig | undefined {
    return this.resources.find((item) => item.id === id);
  }

  /** 依据场景模型类型找到对应的默认资源 config。 */
  getByModelType(modelType: ModelType): BuiltinResourceConfig | undefined {
    return this.resources.find((item) => COMPONENT_MODEL_TYPE[item.type] === modelType);
  }

  /** 资源对应的场景模型类型（标签类返回 null）。 */
  modelTypeOf(config: BuiltinResourceConfig): ModelType | null {
    return COMPONENT_MODEL_TYPE[config.type];
  }

  /** 依据 nodeTexture id 找到程序贴图预设。 */
  texturePreset(nodeTexture: string | null): NodeTexturePresetConfig | undefined {
    if (!nodeTexture) return undefined;
    return this.textures.find((item) => item.id === nodeTexture);
  }

  /**
   * 解析资源贴图：
   * 1. `assetsTexture` 为外部贴图，需调用方异步加载后经 `texture` 传入；
   * 2. `nodeTexture` 命中程序贴图预设时即时生成；
   * 3. 其余情况视为 png / asset uri，同样由调用方加载。
   */
  createTexture(config: BuiltinResourceConfig, color: string): THREE.Texture | null {
    if (config.assetsTexture) return null;
    const preset = this.texturePreset(config.nodeTexture);
    return preset ? createNodeTexture(preset.kind, { color }) : null;
  }

  /** 需要调用方加载的贴图地址（外部贴图或 png 形式的 nodeTexture）。 */
  textureUrl(config: BuiltinResourceConfig): string | null {
    if (config.assetsTexture) return config.assetsTexture;
    if (config.nodeTexture && !this.texturePreset(config.nodeTexture)) return config.nodeTexture;
    return null;
  }

  /**
   * 依据 config 构建三维对象。
   *
   * 道路 / 人行道没有独立组件：几何统一交给剖面扫掠器，
   * 样式与尺寸全部来自 config 的 roadStyle / profile。
   */
  buildObject(config: BuiltinResourceConfig, options: ResourceBuildOptions = {}): THREE.Object3D {
    const context = this.buildContext(config, options);
    if (config.type === 'Road' || config.type === 'Sidewalk') {
      const object = buildRoadPlotObject({
        config,
        points: context.points,
        drawMode: context.drawMode,
        sampleHeight: context.sampleHeight,
        jointStart: context.jointStart,
        jointEnd: context.jointEnd,
        color: context.color,
        roughness: context.roughness,
        metalness: context.metalness,
      });
      // 点列不足时返回空对象，避免资源预览崩溃
      return object ?? new THREE.Group();
    }
    const component = createParametricComponent(config.type);
    return component.build(context);
  }

  /** 依据 config 构建标签实例（编辑器放置标签时使用）。 */
  toLabel(config: BuiltinResourceConfig): Label {
    const component = new LabelComponent(config.type === 'LabelText' ? 'LabelText' : 'LabelIcon');
    return component.createLabel(this.buildContext(config, {}));
  }

  private buildContext(
    config: BuiltinResourceConfig,
    options: ResourceBuildOptions,
  ): ParametricBuildContext {
    const params = { ...config.params };
    const color =
      options.color ?? (typeof params.color === 'string' ? params.color : FALLBACK_COLOR);
    return {
      params,
      points: options.points ?? [],
      color,
      texture: options.texture ?? this.createTexture(config, color),
      sampleHeight: options.sampleHeight ?? null,
      drawMode: options.drawMode,
      jointStart: options.jointStart,
      jointEnd: options.jointEnd,
      roughness: options.roughness ?? this.numberParam(params, 'roughness'),
      metalness: options.metalness ?? this.numberParam(params, 'metalness'),
      meta: { id: config.id, name: config.name, category: config.category },
    };
  }

  private numberParam(params: Record<string, string | number>, key: string): number | undefined {
    const value = params[key];
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
  }
}

/** 内置资源目录（打包自 JSON config）。 */
export const BUILTIN_RESOURCE_CATALOG = new ResourceCatalog(
  catalogData as unknown as ResourceCatalogJSON,
);