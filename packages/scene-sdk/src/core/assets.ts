export interface AssetResolverOptions {
  resolve(uri: string): Promise<ArrayBuffer | string | null>;
}

export class AssetResolver {
  constructor(private readonly options?: AssetResolverOptions) {}

  async resolveBuffer(uri: string): Promise<ArrayBuffer | null> {
    if (!this.options || !uri) return null;
    try {
      const result = await this.options.resolve(uri);
      return result instanceof ArrayBuffer ? result : null;
    } catch {
      return null;
    }
  }

  async resolveText(uri: string): Promise<string | null> {
    if (!this.options || !uri) return null;
    try {
      const result = await this.options.resolve(uri);
      return typeof result === 'string' ? result : null;
    } catch {
      return null;
    }
  }
}