/**
 * 参数化模型基础类。
 *
 * 用于描述资源库中的内置参数化模型资源，通过参数约束与默认值
 * 生成可重复使用的模型实例。后续可在其上扩展几何体构建逻辑。
 */
import type { ModelType } from '@scene/shared';

export interface ParametricModelParam {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
}

export interface ParametricModelOptions {
  id: string;
  name: string;
  type: ModelType;
  params: ParametricModelParam[];
  defaults: Record<string, number>;
}

export class ParametricModel {
  readonly id: string;
  readonly name: string;
  readonly type: ModelType;
  readonly params: ParametricModelParam[];
  readonly defaults: Record<string, number>;

  constructor(options: ParametricModelOptions) {
    this.id = options.id;
    this.name = options.name;
    this.type = options.type;
    this.params = options.params;
    this.defaults = options.defaults;
  }

  buildParams(overrides: Record<string, number> = {}): Record<string, number> {
    return { ...this.defaults, ...overrides };
  }

  toJSON(): ParametricModelOptions {
    return {
      id: this.id,
      name: this.name,
      type: this.type,
      params: this.params,
      defaults: this.defaults,
    };
  }
}