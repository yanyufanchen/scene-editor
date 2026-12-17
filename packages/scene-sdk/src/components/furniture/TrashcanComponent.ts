/**
 * 垃圾桶组件：基于 three.js 内置的 TrashcanGenerator 程序化生成器构建。
 *
 * TrashcanGenerator 以网格编织桶身 + 顶部压环 + 桶内垃圾堆构成，通过实例化
 * 网格（InstancedMesh）一次绘制整只垃圾桶——绿色金属编织网、顶部压环与深色
 * 垃圾堆由 baked partId 在单个着色器内区分。其「canonical model」以 y=0
 * 接地、居中 X/Z 构建。
 */
import * as THREE from 'three';
import { TrashcanGenerator } from 'three/examples/jsm/generators/city/TrashcanGenerator.js';
import type { ParametricComponentType } from '@scene/shared';
import type { ParametricBuildContext } from '../parametric/ParametricComponent';
import { ParametricComponent } from '../parametric/ParametricComponent';
import { buildInstancedProp } from './kit';

export class TrashcanComponent extends ParametricComponent {
  readonly type: ParametricComponentType = 'Trashcan';
  readonly modelType = 'trashcan' as const;

  build(context: ParametricBuildContext): THREE.Object3D {
    const radius = this.num(context, 'radius', 0.28);
    const height = this.num(context, 'height', 0.8);

    const generator = new TrashcanGenerator({ radius, height });
    return buildInstancedProp(generator, '垃圾桶');
  }
}