/**
 * 标签参数模型组件。
 *
 * 将资源 config 中的标签参数（文案、主色、图标）转换为 Label 实例，
 * 标签渲染为 CSS2D 覆盖层，与三维场景中的锚点同步投影。
 */
import type * as THREE from 'three';
import type { LabelKind } from '@scene/shared';
import { Label } from '../../library/Label';
import { ParametricComponent, type ParametricBuildContext } from './ParametricComponent';

export class LabelComponent extends ParametricComponent {
  readonly type: 'LabelIcon' | 'LabelText';
  readonly modelType = null;

  constructor(type: 'LabelIcon' | 'LabelText' = 'LabelIcon') {
    super();
    this.type = type;
  }

  build(context: ParametricBuildContext): THREE.Object3D {
    return this.createLabel(context).createCSS2DObject();
  }

  /** 由配置参数创建标签实例（编辑器放置标签时使用）。 */
  createLabel(context: ParametricBuildContext): Label {
    const kind: LabelKind = this.type === 'LabelIcon' ? 'icon' : 'text';
    return new Label({
      id: context.meta?.id ?? `label_${kind}`,
      name: context.meta?.name ?? this.str(context, 'name', kind === 'icon' ? '图标标签' : '文字标签'),
      kind,
      category: context.meta?.category ?? '标签',
      text: this.str(context, 'text', context.meta?.name ?? '标签'),
      color: this.str(context, 'color', context.color),
      icon: this.str(context, 'icon', '') || undefined,
      // 风格参数：由 config 的 params 透传给 Label，决定底板与图标尺寸
      props: {
        plateSize: this.num(context, 'plateSize', 44),
        iconSize: this.num(context, 'iconSize', 28),
        radius: this.num(context, 'radius', 12),
        shape: this.str(context, 'shape', 'chip'),
      },
    });
  }
}