import * as THREE from 'three';
import { PMREMGenerator, WebGPURenderer } from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { AssetSummary, MaterialDefinition, MaterialMapSlot } from '@scene/shared';

export const MATERIAL_VIEWER_BACKGROUND = '#1a1a20';

export interface MaterialViewerOptions {
  textures?: AssetSummary[];
  background?: string;
}

export class MaterialViewer {
  private readonly renderer: WebGPURenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private environment: THREE.Texture | null = null;
  private readonly container: HTMLElement;
  private readonly observer: ResizeObserver;
  private readonly textures: AssetSummary[];
  private readonly loadedTextures = new Set<THREE.Texture>();
  private material: THREE.Material | null = null;
  private sphere: THREE.Mesh | null = null;
  private frame = 0;
  private ready: Promise<WebGPURenderer>;
  private disposed = false;

  constructor(container: HTMLElement, options: MaterialViewerOptions = {}) {
    this.container = container;
    this.textures = options.textures ?? [];
    const width = container.clientWidth || 1;
    const height = container.clientHeight || 1;

    this.renderer = new WebGPURenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1;
    container.appendChild(this.renderer.domElement);
    this.ready = this.renderer.init();

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(options.background ?? MATERIAL_VIEWER_BACKGROUND);

    this.camera = new THREE.PerspectiveCamera(45, width / height, 0.01, 100);
    this.camera.position.set(0, 0.4, 3.4);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.minDistance = 1.6;
    this.controls.maxDistance = 8;
    this.controls.target.set(0, 0, 0);

    this.ready.then(() => {
      if (this.disposed) return;
      const pmrem = new PMREMGenerator(this.renderer);
      this.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
      this.scene.environment = this.environment;
      this.loop();
    });

    const hemi = new THREE.HemisphereLight(0xffffff, 0x1c1c24, 0.7);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(3, 4, 4);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0xb8c9ff, 0.5);
    rim.position.set(-4, 2, -3);
    this.scene.add(rim);

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(2.2, 64),
      new THREE.MeshStandardMaterial({ color: 0x1c1c22, roughness: 0.9, metalness: 0 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -1.08;
    this.scene.add(floor);

    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
  }

  async load(definition: MaterialDefinition): Promise<void> {
    this.disposeMaterial();
    const material = createMaterial(definition);
    this.material = material;

    const sphere = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 48), material);
    this.sphere = sphere;
    this.scene.add(sphere);

    await this.applyMaps(material, definition);
  }

  async render(): Promise<void> {
    await this.ready;
    if (this.disposed) return;
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.controls.dispose();
    this.disposeMaterial();
    this.loadedTextures.forEach((texture) => texture.dispose());
    this.loadedTextures.clear();
    this.scene.children.forEach((child) => {
      if (child instanceof THREE.Mesh) child.geometry.dispose();
    });
    this.environment?.dispose();
    await this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private disposeMaterial(): void {
    if (this.sphere) {
      this.scene.remove(this.sphere);
      this.sphere.geometry.dispose();
      this.sphere = null;
    }
    this.material?.dispose();
    this.material = null;
  }

  private loop(): void {
    this.frame = requestAnimationFrame(() => this.loop());
    void this.render();
  }

  private resize(): void {
    const width = this.container.clientWidth || 1;
    const height = this.container.clientHeight || 1;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private async applyMaps(
    material: THREE.Material,
    definition: MaterialDefinition,
  ): Promise<void> {
    const entries = Object.entries(definition.maps ?? {}) as [
      MaterialMapSlot,
      string | undefined,
    ][];

    await Promise.all(
      entries.map(async ([slot, textureRef]) => {
        if (!textureRef) return;
        const asset = this.textures.find(
          (item) => item.uri === textureRef || item.id === textureRef,
        );
        if (!asset) return;
        try {
          const texture = await loadTexture(asset.uri, slot === 'map');
          this.loadedTextures.add(texture);
          if (slot in material) {
            (material as unknown as Record<string, unknown>)[slot] = texture;
            material.needsUpdate = true;
          }
        } catch {
          // 单个贴图加载失败不影响其他贴图
        }
      }),
    );
  }
}

function createMaterial(definition: MaterialDefinition): THREE.Material {
  const color = new THREE.Color(definition.color || '#ffffff');
  const opacity = Number.isFinite(definition.opacity) ? (definition.opacity as number) : 1;
  const transparent = opacity < 1;
  const roughness = Number.isFinite(definition.roughness) ? definition.roughness : 0.6;
  const metalness = Number.isFinite(definition.metalness) ? definition.metalness : 0.1;
  const emissive = new THREE.Color(definition.emissive || '#000000');

  switch (definition.type) {
    case 'MeshPhysicalMaterial':
      return new THREE.MeshPhysicalMaterial({
        color,
        transparent,
        opacity,
        roughness,
        metalness,
        clearcoat: 0.6,
        clearcoatRoughness: 0.2,
      });
    case 'MeshPhongMaterial': {
      const material = new THREE.MeshPhongMaterial({
        color,
        transparent,
        opacity,
        shininess: Math.max(0, 100 - roughness * 100),
      });
      material.emissive = emissive;
      return material;
    }
    case 'MeshLambertMaterial': {
      const material = new THREE.MeshLambertMaterial({ color, transparent, opacity });
      material.emissive = emissive;
      return material;
    }
    case 'MeshBasicMaterial':
      return new THREE.MeshBasicMaterial({ color, transparent, opacity });
    default: {
      const material = new THREE.MeshStandardMaterial({
        color,
        transparent,
        opacity,
        roughness,
        metalness,
      });
      material.emissive = emissive;
      return material;
    }
  }
}

async function loadTexture(uri: string, colorTexture: boolean): Promise<THREE.Texture> {
  const response = await fetch(uri);
  if (!response.ok) throw new Error('贴图读取失败');
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  try {
    const texture = await new THREE.TextureLoader().loadAsync(objectUrl);
    texture.colorSpace = colorTexture ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.needsUpdate = true;
    return texture;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}