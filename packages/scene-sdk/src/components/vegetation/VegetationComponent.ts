/**
 * 植被组件基类。
 *
 * 三类植被（乔木 / 灌木 / 草坪）都由资源 config 的参数驱动生成。
 * 统一走「外部生成器直接产出对象」路径：乔木 / 灌木由 ez-tree 生成，
 * 草坪由 `grassKit.ts` 的实例化草叶生成。子类只负责实现 `buildExternal`，
 * 基类负责统一命名与返回。
 */
import * as THREE from 'three';
import { ParametricComponent, type ParametricBuildContext } from '../parametric/ParametricComponent';

export abstract class VegetationComponent extends ParametricComponent {
  /** 植被对象名称，用于场景树与调试定位。 */
  protected abstract readonly vegetationName: string;

  build(context: ParametricBuildContext): THREE.Object3D {
    const object = this.buildExternal(context) ?? new THREE.Group();
    object.name = this.vegetationName;
    return object;
  }

  /** 由外部生成器（ez-tree / grassKit）直接产出整棵植被对象。 */
  protected abstract buildExternal(context: ParametricBuildContext): THREE.Object3D | null;
}