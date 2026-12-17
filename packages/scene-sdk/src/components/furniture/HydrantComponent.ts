/**
 * 消防栓组件：基于 three.js 内置的 HydrantGenerator 程序化生成器构建。
 *
 * HydrantGenerator 以铸铁桶身 + 喇叭底座 + 圆顶阀帽 + 六角操作螺母构成，
 * 两侧出水口与前向泵口一并建模，通过实例化网格（InstancedMesh）一次绘制
 * 整只消防栓——做旧红漆与裸金属阀帽由 baked partId 在单个着色器内区分。
 * 其「canonical model」以 y=0 接地、居中 X/Z、泵口朝向 +Z 构建。
 */
import * as THREE from 'three';
import { HydrantGenerator } from 'three/examples/jsm/generators/city/HydrantGenerator.js';
import type { ParametricComponentType } from '@scene/shared';
import type { ParametricBuildContext } from '../parametric/ParametricComponent';
import { ParametricComponent } from '../parametric/ParametricComponent';
import { buildInstancedProp } from './kit';

export class HydrantComponent extends ParametricComponent {
  readonly type: ParametricComponentType = 'Hydrant';
  readonly modelType = 'hydrant' as const;

  build(context: ParametricBuildContext): THREE.Object3D {
    const radius = this.num(context, 'radius', 0.13);
    const height = this.num(context, 'height', 0.55);

    const generator = new HydrantGenerator({ radius, height });
    return buildInstancedProp(generator, '消防栓');
  }
}