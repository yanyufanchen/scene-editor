/**
 * 建筑组件基类。
 *
 * 建筑类组件共用同一套构建流程：
 *   1. 从资源 config 解析建筑参数（尺寸、层数、配色）；
 *   2. 创建按材质分桶的几何收集器；
 *   3. 由具体风格类生成体量、立面与细部；
 *   4. 分桶合并为网格并组装成 Group。
 *
 * 子类只需实现材质与造型两部分，几何写入通过 addBox / addFacade /
 * addMassShell / addPanel 等原语完成，无需关心合并与 UV 平铺细节。
 */
import * as THREE from 'three';
import type { ParametricComponentType } from '@scene/shared';
import { ParametricComponent, type ParametricBuildContext } from '../parametric/ParametricComponent';
import {
  assembleBuilding,
  createBuildingBuckets,
  pushBox,
  pushFacade,
  pushMassShell,
  type BuildingBucketKey,
  type BuildingBuckets,
  type BuildingMaterials,
  type MassShell,
  type Vec3,
} from './buildingKit';

/** 建筑通用参数：由资源 config 的 params 解析而来。 */
export interface BuildingParams {
  /** 标准层面宽（X 方向）。 */
  width: number;
  /** 标准层进深（Z 方向）。 */
  depth: number;
  /** 标准层总层数（不含架空层）。 */
  floors: number;
  /** 标准层层高。 */
  floorHeight: number;
  /** 底部架空 / 大堂层数。 */
  podiumFloors: number;
  /** 顶部退台层数。 */
  setbackFloors: number;
  /** 标准开间宽度，用于立面贴图平铺与窗洞节奏。 */
  bayWidth: number;
  /** 窗墙比。 */
  windowRatio: number;
  /** 浅灰主墙面色。 */
  wallColor: string;
  /** 深灰装饰色。 */
  accentColor: string;
  /** 玻璃色。 */
  glassColor: string;
  /** 大堂暖棕饰面色。 */
  lobbyColor: string;
}

export interface FacadePatchInput {
  width: number;
  height: number;
  x: number;
  y: number;
  z: number;
  rotationY?: number;
}

/** 一面带凹槽墙板的构造参数。 */
export interface GroovedFaceConfig {
  /** 面朝向。 */
  normal: 'front' | 'back' | 'left' | 'right';
  /** 面中心在横向（x 或 z）的坐标。 */
  center: number;
  /** 面宽度。 */
  span: number;
  /** 面所在平面的坐标（front/back 为 z，left/right 为 x）。 */
  plane: number;
  bottom: number;
  height: number;
  /** 竖向分板数。 */
  floors: number;
  /** 横向分板数，>1 时生成竖向凹槽。 */
  columns?: number;
  /** 板厚，即凹槽深度。 */
  thickness?: number;
  /** 缝宽。 */
  groove?: number;
  /** 是否在板面叠加立面贴图。 */
  texture?: boolean;
}

export abstract class BuildingComponent extends ParametricComponent {
  /** 风格名称，用于对象命名。 */
  abstract readonly style: string;
  /** 立面贴图单个横向周期覆盖的开间数。 */
  abstract readonly facadeBays: number;

  private params!: BuildingParams;
  private buckets!: BuildingBuckets;

  build(context: ParametricBuildContext): THREE.Object3D {
    this.params = this.resolveParams(context);
    this.buckets = createBuildingBuckets();
    const materials = this.createMaterials(this.params, context);
    this.buildMassing();
    const group = assembleBuilding(this.buckets, materials);
    group.name = this.style;
    return group;
  }

  /** 已解析的建筑参数，供造型方法使用。 */
  protected get p(): BuildingParams {
    return this.params;
  }

  protected resolveParams(context: ParametricBuildContext): BuildingParams {
    const floors = Math.max(1, Math.round(this.num(context, 'floors', 26)));
    const setbackFloors = Math.min(
      Math.max(0, floors - 1),
      Math.max(0, Math.round(this.num(context, 'setbackFloors', 4))),
    );
    return {
      width: Math.max(6, this.num(context, 'width', 46)),
      depth: Math.max(4, this.num(context, 'depth', 16)),
      floors,
      floorHeight: Math.min(6, Math.max(2.2, this.num(context, 'floorHeight', 3.1))),
      podiumFloors: Math.max(0, Math.round(this.num(context, 'podiumFloors', 2))),
      setbackFloors,
      bayWidth: Math.max(1.8, this.num(context, 'bayWidth', 4.2)),
      windowRatio: Math.min(0.95, Math.max(0.4, this.num(context, 'windowRatio', 0.78))),
      wallColor: this.str(context, 'wallColor', '#d6d8db'),
      accentColor: this.str(context, 'accentColor', '#4b5057'),
      glassColor: this.str(context, 'glassColor', '#5b6d79'),
      lobbyColor: this.str(context, 'lobbyColor', '#8a5f42'),
    };
  }

  /** 创建建筑材质集合；立面材质需携带程序化 PBR 贴图。 */
  protected abstract createMaterials(
    params: BuildingParams,
    context: ParametricBuildContext,
  ): BuildingMaterials;

  /** 生成建筑造型，把几何写入各材质分桶。 */
  protected abstract buildMassing(): void;

  /** 立面横向 UV 平铺次数：按开间宽度对齐，避免出现半截窗。 */
  protected repeatX(width: number): number {
    return Math.max(1, Math.round(width / (this.params.bayWidth * this.facadeBays)));
  }

  /** 立面纵向 UV 平铺次数：按层高对齐。 */
  protected repeatY(height: number): number {
    return Math.max(1, Math.round(height / this.params.floorHeight));
  }

  protected addBox(bucket: BuildingBucketKey, size: Vec3, center: Vec3): void {
    pushBox(this.buckets[bucket], size, center);
  }

  /** 写入带贴图平铺的立面片。 */
  protected addFacade(patch: FacadePatchInput): void {
    pushFacade(this.buckets.facade, {
      ...patch,
      uRepeat: this.repeatX(patch.width),
      vRepeat: this.repeatY(patch.height),
    });
  }

  /** 写入四向（或指定朝向）的体量立面。 */
  protected addMassShell(mass: MassShell): void {
    pushMassShell(
      this.buckets.facade,
      mass,
      (width) => this.repeatX(width),
      (height) => this.repeatY(height),
    );
  }

  /** 写入不带平铺的单面片，用于玻璃幕墙等纯色构件。 */
  protected addPanel(bucket: BuildingBucketKey, patch: FacadePatchInput): void {
    pushFacade(this.buckets[bucket], patch);
  }

  /**
   * 写入自定义几何体（如圆柱面弧形幕墙）。
   * 几何体需与桶内其余几何体属性一致（position / normal / uv 且带索引）。
   */
  protected addGeometry(bucket: BuildingBucketKey, geometry: THREE.BufferGeometry): void {
    this.buckets[bucket].push(geometry);
  }

  /**
   * 前凸板块 + 后退基层构成真实凹槽墙面。
   * 横向按层分板（缝在层间），columns > 1 时再按等宽竖向分板；
   * 板块正面位于 plane 平面，缝隙处露出后退一个板厚的基层，
   * 因此调用方需保证其后的基层体量比 plane 内退 thickness。
   */
  protected addGroovedFace(config: GroovedFaceConfig): void {
    const thickness = config.thickness ?? 0.12;
    const groove = config.groove ?? 0.08;
    const columns = Math.max(1, config.columns ?? 1);
    const floors = Math.max(1, config.floors);
    const bandHeight = config.height / floors;
    const panelHeight = Math.max(0.3, bandHeight - groove);
    const panelWidth = (config.span - groove * (columns - 1)) / columns;
    const lateralFacing = config.normal === 'front' || config.normal === 'back';
    const outward = config.normal === 'front' || config.normal === 'right' ? 1 : -1;

    for (let floor = 0; floor < floors; floor += 1) {
      const y = config.bottom + floor * bandHeight + panelHeight / 2;
      for (let column = 0; column < columns; column += 1) {
        const lateral =
          -config.span / 2 + column * (panelWidth + groove) + panelWidth / 2;
        const offset = config.center + lateral;
        const plane = config.plane - (outward * thickness) / 2;

        if (lateralFacing) {
          this.addBox('structure', [panelWidth, panelHeight, thickness], [offset, y, plane]);
        } else {
          this.addBox('structure', [thickness, panelHeight, panelWidth], [plane, y, offset]);
        }

        if (!config.texture) {
          continue;
        }
        const rotationY =
          config.normal === 'front'
            ? 0
            : config.normal === 'back'
              ? Math.PI
              : config.normal === 'right'
                ? Math.PI / 2
                : -Math.PI / 2;
        const textureOffset = outward * 0.04;
        if (lateralFacing) {
          this.addFacade({
            width: panelWidth,
            height: panelHeight,
            x: offset,
            y,
            z: config.plane + textureOffset,
            rotationY,
          });
        } else {
          this.addFacade({
            width: panelWidth,
            height: panelHeight,
            x: config.plane + textureOffset,
            y,
            z: offset,
            rotationY,
          });
        }
      }
    }
  }
}

/** 建筑组件类型约束：保证注册表与类型定义一致。 */
export type BuildingComponentType = Extract<
  ParametricComponentType,
  'Residential' | 'NeoClassicalResidential' | 'CommercialComplex' | 'MixedUseOffice'
>;