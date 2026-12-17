/**
 * 乔木组件：基于 @dgreenheck/ez-tree 生成程序化树木。
 *
 * ez-tree 负责枝干递归生长与枝梢叶片布点，产出「枝干 / 叶片」两组原始顶点数据。
 * 组件把这些原始数组重建为 BufferGeometry（索引按需使用 32 位，叶片再多也不会溢出），
 * 换成场景统一的 PBR 材质与色调，并按 `trunkHeight` 归一化整树尺寸，
 * 让参数面板里的树高直接以「米」为单位生效。
 * 几何重建与材质组装逻辑见 `ezTreeKit.ts`，与灌木组件共用。
 */
import * as THREE from 'three';
import type { ParametricComponentType } from '@scene/shared';
import type { ParametricBuildContext } from '../parametric/ParametricComponent';
import { VegetationComponent } from './VegetationComponent';
import { buildEzTree, clonePreset } from './ezTreeKit';

/** 资源未指定树种时的兜底预设。 */
const DEFAULT_PRESET = 'Oak Large';

/**
 * 用参数面板的数值覆盖预设值。
 * 参数缺失时保持预设原值，避免不同树种（如针叶树只有 1 级枝干）被默认值改写骨架。
 */
function applyParam(
  context: ParametricBuildContext,
  key: string,
  min: number,
  max: number,
  apply: (value: number) => void,
  round = false,
): void {
  const raw = context.params[key];
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return;
  apply(Math.min(max, Math.max(min, round ? Math.round(raw) : raw)));
}

export class TreeComponent extends VegetationComponent {
  readonly type: ParametricComponentType = 'VegetationTree';
  readonly modelType = 'vegetationTree' as const;
  protected readonly vegetationName = '乔木';

  protected override buildExternal(context: ParametricBuildContext): THREE.Object3D {
    const options = clonePreset(this.str(context, 'preset', DEFAULT_PRESET));

    applyParam(context, 'seed', 1, 999, (value) => {
      options.seed = value;
    }, true);
    applyParam(context, 'girth', 0.2, 2.5, (value) => {
      const radius = options.branch.radius as unknown as Record<string, number>;
      Object.keys(radius).forEach((level) => {
        radius[level] *= value;
      });
    });
    applyParam(context, 'levels', 1, 3, (value) => {
      options.branch.levels = value;
    }, true);
    applyParam(context, 'children', 2, 24, (value) => {
      options.branch.children['0'] = value;
    }, true);
    applyParam(context, 'angle', 5, 140, (value) => {
      options.branch.angle['1'] = value;
    });
    applyParam(context, 'leafCount', 1, 40, (value) => {
      options.leaves.count = value;
    }, true);
    applyParam(context, 'leafSize', 0.5, 12, (value) => {
      options.leaves.size = value;
    });

    return buildEzTree(options, {
      color: this.str(context, 'color', context.color),
      roughness: this.num(context, 'roughness', 0.95),
      metalness: this.num(context, 'metalness', 0),
      height: Math.max(0.1, this.num(context, 'trunkHeight', 4.2)),
      lean: this.num(context, 'lean', 0),
    });
  }
}