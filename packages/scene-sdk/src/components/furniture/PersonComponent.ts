/**
 * 行人组件：基于 three.js 内置的 PersonGenerator 程序化生成器构建。
 *
 * PersonGenerator 为低多边形行人，内置行走 / 站立两种姿态，通过两个共享
 * 实例化网格（InstancedMesh）绘制人群——服装 / 肤色 / 发型由确定性哈希按
 * 实例分配，身体分区由 baked partId 在单个着色器内区分。其「canonical
 * model」以 y=0 接地、居中 X/Z、朝向 +Z 构建。
 */
import * as THREE from 'three';
import { PersonGenerator } from 'three/examples/jsm/generators/city/PersonGenerator.js';
import type { ParametricComponentType } from '@scene/shared';
import type { ParametricBuildContext } from '../parametric/ParametricComponent';
import { ParametricComponent } from '../parametric/ParametricComponent';
import { markMaterialsOwned } from './kit';

export class PersonComponent extends ParametricComponent {
  readonly type: ParametricComponentType = 'Person';
  readonly modelType = 'person' as const;

  build(context: ParametricBuildContext): THREE.Object3D {
    const height = this.num(context, 'height', 1.75);

    const generator = new PersonGenerator({ height });
    const people = generator.build([new THREE.Matrix4()]);
    // 行走 / 站立两个实例化网格共享同一份节点材质，标记后随场景统一释放。
    markMaterialsOwned(people);

    const group = new THREE.Group();
    group.name = '行人';
    group.add(people);
    return group;
  }
}