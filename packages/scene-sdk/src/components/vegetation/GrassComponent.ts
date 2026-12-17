/**
 * 草坪组件：实例化草叶草地（参考 threejs-grass）。
 *
 * 用一张草叶几何体 + InstancedMesh 批量布下成千上万片草叶，草叶根黄梢绿、
 * 朝向俯仰随机，配合逐顶点风动位移与草坪垫层底色，兼顾风格化与真实感。
 * 草叶几何、垫层与风动注入逻辑见 `grassKit.ts`。
 */
import * as THREE from 'three';
import type { ParametricComponentType } from '@scene/shared';
import type { ParametricBuildContext } from '../parametric/ParametricComponent';
import { buildGrassField } from './grassKit';
import { VegetationComponent } from './VegetationComponent';

export class GrassComponent extends VegetationComponent {
  readonly type: ParametricComponentType = 'VegetationGrass';
  readonly modelType = 'vegetationGrass' as const;
  protected readonly vegetationName = '草坪';

  protected override buildExternal(context: ParametricBuildContext): THREE.Object3D {
    const width = Math.max(0.4, this.num(context, 'width', 6));
    const depth = Math.max(0.4, this.num(context, 'depth', 6));
    const bedThickness = Math.max(0.02, this.num(context, 'thickness', 0.08));
    const height = Math.max(0.08, this.num(context, 'height', 0.34));
    const density = Math.max(10, this.num(context, 'density', 220));
    const bladeWidth = Math.max(0.01, this.num(context, 'bladeWidth', 0.06));
    const seed = Math.round(this.num(context, 'seed', 11));

    return buildGrassField({
      x: 0,
      z: 0,
      width,
      depth,
      y: 0,
      seed,
      height,
      density,
      bladeWidth,
      bedThickness,
      tint: this.str(context, 'color', context.color),
    });
  }
}