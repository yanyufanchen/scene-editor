/**
 * 流光路引参数模型组件。
 *
 * 依据点列与宽度生成贴地宽曲线面片，贴图沿路线方向重复并向前流动，
 * 用于指示路线方向。
 */
import * as THREE from 'three';
import { buildFlowLineGeometry, sampleCatmullRom } from '../utils/plotting';
import { createFlowTexture } from '../utils/plotTextures';
import { createPlotMaterial, ParametricComponent, type ParametricBuildContext } from './ParametricComponent';

export class FlowLineComponent extends ParametricComponent {
  readonly type = 'FlowLine' as const;
  readonly modelType = 'flowLine' as const;

  build(context: ParametricBuildContext): THREE.Object3D {
    const width = this.num(context, 'width', 1.6);
    const texture = this.ensureFlow(
      this.resolveTexture(context, () => createFlowTexture({ color: context.color })),
      'y',
      -0.6,
    );
    // 按世界尺寸平铺：单个贴图单元覆盖的路线长度 = 面片宽度 × 贴图宽高比，
    // 箭头等图案不会被拉长或压扁；不足一个单元时至少保留一次重复
    const length = this.pathLength(context.points);
    const tileLength = this.num(
      context,
      'tileLength',
      width * this.textureAspect(texture),
    );
    texture.repeat.set(1, Math.max(1, length / tileLength));
    const material = createPlotMaterial(context, texture, {
      transparent: true,
      depthWrite: false,
      // 面片法线朝下，需双面渲染才能从上方看到箭头
      doubleSide: true,
    });
    return new THREE.Mesh(buildFlowLineGeometry(context.points, width), material);
  }

  /** 贴图宽高比：优先用生成时记录的尺寸，其次读已加载的图片，最后按方形兜底。 */
  private textureAspect(texture: THREE.Texture): number {
    const recorded = texture.userData?.aspect;
    if (typeof recorded === 'number' && recorded > 0) return recorded;
    const image = texture.image as { width?: number; height?: number } | undefined;
    if (image?.width && image?.height) return image.width / image.height;
    return 1;
  }

  /** 按样条采样累加路径长度，与实际面片几何的走向一致。 */
  private pathLength(points: { x: number; z: number }[]): number {
    const samples = sampleCatmullRom(points, 8);
    let length = 0;
    for (let i = 0; i < samples.length - 1; i += 1) {
      length += Math.hypot(samples[i + 1].x - samples[i].x, samples[i + 1].z - samples[i].z);
    }
    return length;
  }
}