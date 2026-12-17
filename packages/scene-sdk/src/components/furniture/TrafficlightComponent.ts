/**
 * 信号灯组件：基于 three.js 内置的 TrafficlightGenerator 程序化生成器构建。
 *
 * TrafficlightGenerator 以圆杆 + 横臂 + 三色信号灯头 + 行人信号箱构成，
 * 通过实例化网格（InstancedMesh）一次绘制整套信号灯——深色金属、红 / 黄 /
 * 绿三色灯罩由 baked partId 在单个着色器内区分，绿灯带自发光。其
 * 「canonical model」以 y=0 接地、居中 X/Z、横臂朝向 +Z 构建。
 */
import * as THREE from 'three';
import { TrafficlightGenerator } from 'three/examples/jsm/generators/city/TrafficlightGenerator.js';
import type { ParametricComponentType } from '@scene/shared';
import type { ParametricBuildContext } from '../parametric/ParametricComponent';
import { ParametricComponent } from '../parametric/ParametricComponent';
import { buildInstancedProp } from './kit';

export class TrafficlightComponent extends ParametricComponent {
  readonly type: ParametricComponentType = 'Trafficlight';
  readonly modelType = 'trafficlight' as const;

  build(context: ParametricBuildContext): THREE.Object3D {
    const height = this.num(context, 'height', 6.5);
    const reach = this.num(context, 'reach', 5.5);
    const radius = this.num(context, 'radius', 0.14);

    const generator = new TrafficlightGenerator({ height, reach, radius });
    return buildInstancedProp(generator, '信号灯');
  }
}