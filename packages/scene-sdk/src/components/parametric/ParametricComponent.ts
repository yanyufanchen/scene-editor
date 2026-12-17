/**
 * 参数模型组件基类。
 *
 * 每类资源（电子围栏 / 管道 / 流光路引 / 标签）对应一个组件类，
 * 组件只关心「如何用传入的贴图与参数构建对象」，不关心资源从哪来。
 * 资源的具体形态由 config 描述，见 `library/ResourceCatalog.ts`。
 */
import * as THREE from 'three';
import type { ModelType, ParametricComponentType, PlotDrawMode, Vec2 } from '@scene/shared';
import { markFlow } from '../utils/plotting';

/** 组件构建上下文：由资源 config 解析得到的贴图、颜色与几何参数。 */
export interface ParametricBuildContext {
  params: Record<string, string | number>;
  points: Vec2[];
  color: string;
  /** 已解析好的贴图；为 null 时组件回退到自带的默认程序贴图。 */
  texture: THREE.Texture | null;
  roughness?: number;
  metalness?: number;
  /** 地形高度采样（道路 / 人行道等贴地组件按路径逐点贴合地形）。 */
  sampleHeight?: ((x: number, z: number) => number) | null;
  /** 绘制模式：直线折线 / 样条曲线，来自模型 props。 */
  drawMode?: PlotDrawMode;
  /** 起点焊接外延量（米）：与相邻路段共享节点时向后外延，填满转角缺口。 */
  jointStart?: number;
  /** 终点焊接外延量（米）：与相邻路段共享节点时向前外延，填满转角缺口。 */
  jointEnd?: number;
  /** 资源元信息（标签类组件用于构造 Label）。 */
  meta?: {
    id: string;
    name: string;
    category: string;
  };
}

/** 标绘类组件材质选项。 */
export interface ParametricMaterialOptions {
  transparent?: boolean;
  depthWrite?: boolean;
  doubleSide?: boolean;
  /** 自发光：以贴图作为自发光贴图，使光带在暗环境下仍保持高亮。 */
  glow?: boolean;
}

/** 构建标绘类组件的标准材质：贴图承载外观，颜色统一为白色避免二次着色。 */
export function createPlotMaterial(
  context: ParametricBuildContext,
  texture: THREE.Texture,
  options: ParametricMaterialOptions = {},
): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: texture,
    roughness: context.roughness ?? 0.6,
    metalness: context.metalness ?? 0,
    transparent: options.transparent ?? false,
    depthWrite: options.depthWrite ?? true,
    side: options.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
  });
  if (options.glow) {
    material.emissiveMap = texture;
    material.emissive = new THREE.Color(0xffffff);
    material.emissiveIntensity = 1;
  }
  material.userData.__owned = true;
  material.userData.__textures = [texture];
  material.userData.__plotColor = context.color;
  return material;
}

export abstract class ParametricComponent {
  /** 组件类型，对应 config.type。 */
  abstract readonly type: ParametricComponentType;
  /** 对应场景模型类型；标签类返回 null。 */
  abstract readonly modelType: ModelType | null;

  /** 依据上下文构建对象。 */
  abstract build(context: ParametricBuildContext): THREE.Object3D;

  protected num(context: ParametricBuildContext, key: string, fallback: number): number {
    const value = context.params[key];
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  }

  protected str(context: ParametricBuildContext, key: string, fallback: string): string {
    const value = context.params[key];
    return typeof value === 'string' && value.length > 0 ? value : fallback;
  }

  /** 优先使用外部传入的贴图，否则用组件的默认程序贴图。 */
  protected resolveTexture(
    context: ParametricBuildContext,
    createDefault: () => THREE.Texture,
  ): THREE.Texture {
    return context.texture ?? createDefault();
  }

  /**
   * 确保贴图带有流动描述：外部贴图（assetsTexture / png）默认也会流动，
   * 已带流动描述的程序贴图保持不变。
   */
  protected ensureFlow(texture: THREE.Texture, axis: 'x' | 'y', speed: number): THREE.Texture {
    if (!texture.userData?.plotFlow) markFlow(texture, axis, speed);
    return texture;
  }
}