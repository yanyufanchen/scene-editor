/**
 * 特效基础类。
 *
 * 用于描述资源库中的内置特效资源，例如粒子、光晕、雾效等。
 * 后续可在其上扩展特效实例的创建与更新逻辑。
 */
export interface EffectOptions {
  id: string;
  name: string;
  category: string;
  kind: string;
  params: Record<string, unknown>;
}

export class Effect {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly kind: string;
  readonly params: Record<string, unknown>;

  constructor(options: EffectOptions) {
    this.id = options.id;
    this.name = options.name;
    this.category = options.category;
    this.kind = options.kind;
    this.params = options.params;
  }

  toJSON(): EffectOptions {
    return {
      id: this.id,
      name: this.name,
      category: this.category,
      kind: this.kind,
      params: this.params,
    };
  }
}