export const assetResolver = {
  async resolve(uri: string): Promise<ArrayBuffer | string | null> {
    if (!uri.startsWith('asset://')) return null;
    try {
      const response = await fetch(uri);
      if (!response.ok) return null;
      return await response.arrayBuffer();
    } catch {
      return null;
    }
  },
};