/**
 * 电子围栏参数模型组件。
 *
 * 依据点列与高度生成竖向墙片，贴图由资源 config 解析后传入：
 * 程序贴图（默认流光渐变）或外部 png 贴图均可。
 */
import * as THREE from 'three';
import { buildFenceGeometry } from '../utils/plotting';
import { createFenceTexture } from '../utils/plotTextures';
import { createPlotMaterial, ParametricComponent, type ParametricBuildContext } from './ParametricComponent';

export class FenceComponent extends ParametricComponent {
  readonly type = 'Fence' as const;
  readonly modelType = 'fence' as const;

  build(context: ParametricBuildContext): THREE.Object3D {
    const height = this.num(context, 'height', 2.4);
    const texture = this.ensureFlow(
      this.resolveTexture(context, () => createFenceTexture({ color: context.color })),
      'y',
      -0.3,
    );
    // 条纹层数：沿围栏高度方向重复贴图，形成多层横向光带；默认 1 层保持渐变围栏外观
    const bands = this.num(context, 'bands', 1);
    texture.repeat.set(1, Math.max(1, bands));
    const material = createPlotMaterial(context, texture, {
      transparent: true,
      depthWrite: false,
      doubleSide: true,
      glow: this.num(context, 'glow', 0) > 0,
    });
    return new THREE.Mesh(buildFenceGeometry(context.points, height), material);
  }
}