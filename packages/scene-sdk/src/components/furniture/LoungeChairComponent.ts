/**
 * 躺椅组件：基于 three.js 内置的 BenchGenerator 程序化生成器构建。
 *
 * BenchGenerator 以铸铁端框承载多根木条，带后仰的条板靠背，通过实例化
 * 网格（InstancedMesh）一次绘制整把座椅——木纹座面 / 靠背与深色铸铁骨架
 * 由 baked partId 在单个着色器内区分。其「canonical model」以 y=0 接地、
 * 居中 X/Z、沿 X 延伸、座椅朝向 +Z 构建，与本组件既有约定一致。
 *
 * 组件保留原有的 width / depth / height 参数，内部映射到生成器的
 * length / depth / seatHeight / backHeight，落位与朝向仍由调用方控制。
 */
import * as THREE from 'three';
import { BenchGenerator } from 'three/examples/jsm/generators/city/BenchGenerator.js';
import type { ParametricComponentType } from '@scene/shared';
import type { ParametricBuildContext } from '../parametric/ParametricComponent';
import { ParametricComponent } from '../parametric/ParametricComponent';
import { buildInstancedProp } from './kit';

export class LoungeChairComponent extends ParametricComponent {
  readonly type: ParametricComponentType = 'LoungeChair';
  readonly modelType = 'loungeChair' as const;

  build(context: ParametricBuildContext): THREE.Object3D {
    const width = this.num(context, 'width', 1.9);
    const depth = this.num(context, 'depth', 0.72);
    const height = this.num(context, 'height', 0.9);

    // 将组件的宽 / 深 / 高映射到 BenchGenerator 的条板长椅尺寸。
    const generator = new BenchGenerator({
      length: width,
      depth,
      seatHeight: height * 0.5,
      backHeight: height * 0.94,
    });

    return buildInstancedProp(generator, '躺椅');
  }
}