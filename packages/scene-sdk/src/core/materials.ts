import * as THREE from 'three';
import {
  modelTypeDefinition,
  type MaterialDefinition,
  type MaterialMapSlot,
  type ModelType,
  type SceneMaterial,
  type SceneModel,
} from '@scene/shared';

const COLOR_SLOTS: MaterialMapSlot[] = ['map', 'emissiveMap'];

function createThreeMaterial(definition: MaterialDefinition): THREE.Material {
  const color = new THREE.Color(definition.color || '#ffffff');
  const opacity = Number.isFinite(definition.opacity) ? (definition.opacity as number) : 1;
  const transparent = opacity < 1;
  const wireframe = Boolean(definition.wireframe);
  const flatShading = Boolean(definition.flatShading);
  const roughness = Number.isFinite(definition.roughness) ? definition.roughness : 0.6;
  const metalness = Number.isFinite(definition.metalness) ? definition.metalness : 0.05;

  switch (definition.type) {
    case 'MeshBasicMaterial':
      return new THREE.MeshBasicMaterial({ color, transparent, opacity, wireframe });
    case 'MeshLambertMaterial':
      return new THREE.MeshLambertMaterial({ color, transparent, opacity, wireframe, flatShading });
    case 'MeshPhongMaterial': {
      const material = new THREE.MeshPhongMaterial({
        color,
        transparent,
        opacity,
        wireframe,
        flatShading,
        shininess: Math.max(2, 120 - roughness * 118),
      });
      material.emissive = new THREE.Color(definition.emissive || '#000000');
      return material;
    }
    case 'MeshPhysicalMaterial': {
      const material = new THREE.MeshPhysicalMaterial({
        color,
        transparent,
        opacity,
        wireframe,
        flatShading,
        roughness,
        metalness,
        clearcoat: 0.35,
        clearcoatRoughness: 0.25,
      });
      material.emissive = new THREE.Color(definition.emissive || '#000000');
      return material;
    }
    default: {
      const material = new THREE.MeshStandardMaterial({
        color,
        transparent,
        opacity,
        wireframe,
        flatShading,
        roughness,
        metalness,
      });
      material.emissive = new THREE.Color(definition.emissive || '#000000');
      return material;
    }
  }
}

export class MaterialLibrary {
  private definitions = new Map<string, SceneMaterial>();
  private built = new Map<string, THREE.Material>();
  private fallbacks = new Map<ModelType, THREE.Material>();
  private textures = new Map<string, THREE.Texture>();
  private disposed = false;

  setMaterials(list: SceneMaterial[]): void {
    this.clearBuilt();
    this.definitions.clear();
    list.forEach((item) => {
      this.definitions.set(item.id, item);
    });
  }

  list(): SceneMaterial[] {
    return [...this.definitions.values()];
  }

  get(id: string | null | undefined): SceneMaterial | undefined {
    if (!id) return undefined;
    return this.definitions.get(id);
  }

  upsert(material: SceneMaterial): void {
    this.definitions.set(material.id, material);
    this.releaseBuilt(material.id);
  }

  remove(id: string): void {
    this.definitions.delete(id);
    this.releaseBuilt(id);
  }

  getThreeMaterial(id: string | null | undefined): THREE.Material | null {
    if (!id) return null;
    const definition = this.definitions.get(id);
    if (!definition) return null;
    const cached = this.built.get(id);
    if (cached) return cached;
    const material = createThreeMaterial(definition);
    this.applyMaps(material, definition);
    this.built.set(id, material);
    return material;
  }

  resolveForModel(model: SceneModel): THREE.Material {
    return this.getThreeMaterial(model.materialId) ?? this.fallback(model.type);
  }

  private fallback(type: ModelType): THREE.Material {
    const cached = this.fallbacks.get(type);
    if (cached) return cached;
    const definition = modelTypeDefinition(type);
    const material = createThreeMaterial({
      type: 'MeshStandardMaterial',
      color: definition.material.color,
      roughness: definition.material.roughness,
      metalness: definition.material.metalness,
      maps: {},
    });
    if (type === 'water') {
      (material as THREE.MeshStandardMaterial).transparent = true;
      (material as THREE.MeshStandardMaterial).opacity = 0.72;
    }
    this.fallbacks.set(type, material);
    return material;
  }

  private applyMaps(material: THREE.Material, definition: MaterialDefinition): void {
    const entries = Object.entries(definition.maps ?? {}) as [MaterialMapSlot, string | undefined][];
    entries.forEach(([slot, uri]) => {
      if (!uri) return;
      const texture = this.loadTexture(uri, COLOR_SLOTS.includes(slot));
      if (!texture) return;
      if (slot in material) {
        (material as unknown as Record<string, unknown>)[slot] = texture;
        material.needsUpdate = true;
      }
    });
  }

  private loadTexture(uri: string, colorTexture: boolean): THREE.Texture | null {
    const cached = this.textures.get(uri);
    if (cached) return cached;
    try {
      const texture = new THREE.TextureLoader().load(uri);
      texture.colorSpace = colorTexture ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      texture.anisotropy = 4;
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.RepeatWrapping;
      this.textures.set(uri, texture);
      return texture;
    } catch {
      return null;
    }
  }

  private releaseBuilt(id: string): void {
    const material = this.built.get(id);
    if (!material) return;
    this.built.delete(id);
    material.dispose();
  }

  private clearBuilt(): void {
    this.built.forEach((material) => material.dispose());
    this.built.clear();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearBuilt();
    this.fallbacks.forEach((material) => material.dispose());
    this.fallbacks.clear();
    this.textures.forEach((texture) => texture.dispose());
    this.textures.clear();
    this.definitions.clear();
  }
}