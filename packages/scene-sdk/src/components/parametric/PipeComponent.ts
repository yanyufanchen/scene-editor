/**
 * 管道参数模型组件。
 *
 * 依据点列与半径生成管状几何。管状几何的 u 沿路线方向、v 绕圆周，
 * 因此贴图沿 u 重复并沿 u 流动，光脉冲即沿线路方向前进（与流光一致）。
 */
import * as THREE from 'three';
import { buildPipeGeometry, sampleCatmullRom } from '../utils/plotting';
import { createPipeTexture } from '../utils/plotTextures';
import { createPlotMaterial, ParametricComponent, type ParametricBuildContext } from './ParametricComponent';

export class PipeComponent extends ParametricComponent {
  readonly type = 'Pipe' as const;
  readonly modelType = 'pipe' as const;

  build(context: ParametricBuildContext): THREE.Object3D {
    const radius = this.num(context, 'radius', 0.45);
    const texture = this.ensureFlow(
      this.resolveTexture(context, () => createPipeTexture({ color: context.color })),
      'x',
      -0.45,
    );
    // 按世界尺寸平铺：u 方向覆盖路线长度、v 方向覆盖管壁周长，
    // 令单个贴图单元长 = 周长 × 贴图宽高比，贴图即不会被压缩或拉伸
    const length = this.pathLength(context.points);
    const tileLength = this.num(
      context,
      'tileLength',
      2 * Math.PI * radius * this.textureAspect(texture),
    );
    texture.repeat.set(Math.max(1, length / tileLength), 1);
    // 光带贴图两端透明，需开启透明渲染才能呈现渐隐效果
    const transparent = this.num(context, 'transparent', 0) > 0;
    const material = createPlotMaterial(context, texture, {
      transparent,
      depthWrite: !transparent,
    });
    return new THREE.Mesh(buildPipeGeometry(context.points, radius), material);
  }

  /** 贴图宽高比：优先用生成时记录的尺寸，其次读已加载的图片，最后按光带比例兜底。 */
  private textureAspect(texture: THREE.Texture): number {
    const recorded = texture.userData?.aspect;
    if (typeof recorded === 'number' && recorded > 0) return recorded;
    const image = texture.image as { width?: number; height?: number } | undefined;
    if (image?.width && image?.height) return image.width / image.height;
    return 4;
  }

  /** 按样条采样累加路径长度，与实际管状几何的走向一致。 */
  private pathLength(points: { x: number; z: number }[]): number {
    const samples = sampleCatmullRom(points, 8);
    let length = 0;
    for (let i = 0; i < samples.length - 1; i += 1) {
      length += Math.hypot(samples[i + 1].x - samples[i].x, samples[i + 1].z - samples[i].z);
    }
    return length;
  }
}