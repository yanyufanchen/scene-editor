/**
 * 灌木组件：基于 @dgreenheck/ez-tree 的 Bush 预设生成低矮灌木。
 *
 * 单丛灌木由 ez-tree 的 Bush 预设递归生长而成，组件按 `count` / `spread`
 * 在圆形范围内布点，形成一丛高低错落、可供绿篱使用的灌木带。
 * 几何重建与材质组装逻辑见 `ezTreeKit.ts`，与乔木组件共用。
 */
import * as THREE from 'three';
import type { ParametricComponentType } from '@scene/shared';
import type { ParametricBuildContext } from '../parametric/ParametricComponent';
import { VegetationComponent } from './VegetationComponent';
import { buildEzTree, clonePreset } from './ezTreeKit';

/** 资源未指定灌木预设时的兜底预设。 */
const DEFAULT_PRESET = 'Bush 1';

export class ShrubComponent extends VegetationComponent {
  readonly type: ParametricComponentType = 'VegetationShrub';
  readonly modelType = 'vegetationShrub' as const;
  protected readonly vegetationName = '灌木';

  protected override buildExternal(context: ParametricBuildContext): THREE.Object3D {
    const preset = this.str(context, 'preset', DEFAULT_PRESET);
    const height = Math.max(0.15, this.num(context, 'height', 0.9));
    const count = Math.max(1, Math.round(this.num(context, 'count', 3)));
    const spread = Math.max(0, this.num(context, 'spread', 0.7));
    const seed = Math.round(this.num(context, 'seed', 3));
    const color = this.str(context, 'color', context.color);
    const roughness = this.num(context, 'roughness', 0.95);
    const metalness = this.num(context, 'metalness', 0);
    const lean = this.num(context, 'lean', 0);

    const group = new THREE.Group();
    for (let i = 0; i < count; i += 1) {
      const options = clonePreset(preset);
      options.seed = seed * 5717 + i * 13 + 29;
      const bush = buildEzTree(options, { color, roughness, metalness, height, lean });
      if (count > 1) {
        const angle = (i / count) * Math.PI * 2;
        const distance = i === 0 ? 0 : spread;
        bush.position.set(Math.cos(angle) * distance, 0, Math.sin(angle) * distance);
      }
      group.add(bush);
    }
    return group;
  }
}