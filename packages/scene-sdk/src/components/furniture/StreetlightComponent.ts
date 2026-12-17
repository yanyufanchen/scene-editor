/**
 * 路灯组件：基于 three.js 内置的 StreetlightGenerator 程序化生成器构建。
 *
 * StreetlightGenerator 以锥形灯杆 + 弧形挑臂 + 暖光灯具构成，通过实例化
 * 网格（InstancedMesh）一次绘制整套路灯——深色金属灯杆与暖白灯罩由 baked
 * partId 在单个着色器内区分，灯罩带自发光。其「canonical model」以 y=0
 * 接地、居中 X/Z、灯臂朝向 +Z 构建。
 */
import * as THREE from 'three';
import { StreetlightGenerator } from 'three/examples/jsm/generators/city/StreetlightGenerator.js';
import type { ParametricComponentType } from '@scene/shared';
import type { ParametricBuildContext } from '../parametric/ParametricComponent';
import { ParametricComponent } from '../parametric/ParametricComponent';
import { buildInstancedProp } from './kit';

export class StreetlightComponent extends ParametricComponent {
  readonly type: ParametricComponentType = 'Streetlight';
  readonly modelType = 'streetlight' as const;

  build(context: ParametricBuildContext): THREE.Object3D {
    const height = this.num(context, 'height', 9);
    const reach = this.num(context, 'reach', 2.4);
    const radius = this.num(context, 'radius', 0.1);

    const generator = new StreetlightGenerator({ height, reach, radius });
    return buildInstancedProp(generator, '路灯');
  }
}