import * as THREE from 'three';

export class DisposeRegistry {
  private items = new Set<() => void>();

  add(dispose: () => void): () => void {
    this.items.add(dispose);
    return dispose;
  }

  releaseAll(): void {
    this.items.forEach((dispose) => {
      try {
        dispose();
      } catch {
        void 0;
      }
    });
    this.items.clear();
  }
}

export function disposeObject(root: THREE.Object3D): void {
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (!material) return;
    const list = Array.isArray(material) ? material : [material];
    list.forEach((item) => {
      Object.values(item as unknown as Record<string, unknown>).forEach((value) => {
        if (value instanceof THREE.Texture) value.dispose();
      });
      item.dispose();
    });
  });
}