/**
 * 材质基础类。
 *
 * 用于描述资源库中的内置材质资源，包装一份材质定义，供编辑器
 * 场景中的模型直接引用。后续可在其上扩展材质预设分类与预览能力。
 */
import type { MaterialDefinition } from '@scene/shared';

export interface MaterialOptions {
  id: string;
  name: string;
  category: string;
  definition: MaterialDefinition;
}

export class Material {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly definition: MaterialDefinition;

  constructor(options: MaterialOptions) {
    this.id = options.id;
    this.name = options.name;
    this.category = options.category;
    this.definition = options.definition;
  }

  toJSON(): MaterialOptions {
    return {
      id: this.id,
      name: this.name,
      category: this.category,
      definition: this.definition,
    };
  }
}