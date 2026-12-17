import * as THREE from 'three';
import { PMREMGenerator, RenderPipeline, WebGPURenderer } from 'three/webgpu';
import { pass, mrt, output, emissive, renderOutput } from 'three/tsl';
import { bloom } from 'three/examples/jsm/tsl/display/BloomNode.js';
import { fxaa } from 'three/examples/jsm/tsl/display/FXAANode.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  animateFlowTextures,
  BUILTIN_RESOURCE_CATALOG,
  loadExternalTexture,
  loadModelObject,
} from '@scene/sdk/view';
import { defaultPlotPoints, modelTypeDefinition } from '@scene/shared';
import type { AssetSummary, ModelType } from '@scene/shared';

export const MODEL_VIEWER_BACKGROUND = '#1a1a20';

export interface ModelViewerOptions {
  background?: string;
  width?: number;
  height?: number;
}

export class ModelViewer {
  readonly renderer: WebGPURenderer;
  readonly renderPipeline: RenderPipeline;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  private environment: THREE.Texture | null = null;
  private readonly container: HTMLElement;
  private readonly observer: ResizeObserver | null = null;
  private object: THREE.Object3D | null = null;
  private capture: (() => void) | null = null;
  private ready: Promise<WebGPURenderer>;
  private disposed = false;
  private lastFrameTime = 0;

  constructor(container: HTMLElement, options: ModelViewerOptions = {}) {
    this.container = container;
    const width = options.width ?? (container.clientWidth || 1);
    const height = options.height ?? (container.clientHeight || 1);

    this.renderer = new WebGPURenderer();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.5;
    container.appendChild(this.renderer.domElement);
    this.ready = this.renderer.init();

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(options.background ?? MODEL_VIEWER_BACKGROUND);

    this.camera = new THREE.PerspectiveCamera(45, width / height, 0.01, 1000);
    this.camera.position.set(2.4, 1.8, 3.2);

    // 后处理管线（对齐官方 webgpu_water 示例）：
    // 场景 → MRT(output/emissive) → bloom → 色调映射/sRGB → FXAA。
    this.renderPipeline = new RenderPipeline(this.renderer);
    this.renderPipeline.outputColorTransform = false;

    const scenePass = pass(this.scene, this.camera);
    scenePass.setMRT(mrt({ output, emissive }));

    const beautyPass = scenePass.getTextureNode();
    const emissivePass = scenePass.getTextureNode('emissive');
    const bloomPass = bloom(emissivePass, 2);

    this.renderPipeline.outputNode = fxaa(renderOutput(beautyPass.add(bloomPass)));

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 0.1;
    this.controls.maxDistance = 1000;

    this.ready.then(() => {
      if (this.disposed) return;
      const pmrem = new PMREMGenerator(this.renderer);
      this.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
      this.scene.environment = this.environment;
      void this.renderer.setAnimationLoop(this.loop);
    });

    const hemi = new THREE.HemisphereLight(0xffffff, 0x1c1c24, 0.85);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffffff, 1.5);
    key.position.set(4, 6, 4);
    this.scene.add(key);

    const fill = new THREE.DirectionalLight(0xb8c9ff, 0.45);
    fill.position.set(-4, 2, -3);
    this.scene.add(fill);

    if (!options.width || !options.height) {
      this.observer = new ResizeObserver(() => this.resize());
      this.observer.observe(container);
    }
  }

  async load(url: string, ext: string): Promise<void> {
    this.object = await loadModelObject(url, ext);
    this.scene.add(this.object);
    this.fit();
  }

  loadObject(object: THREE.Object3D): void {
    if (this.object) {
      this.scene.remove(this.object);
      disposeObject(this.object);
    }
    this.object = object;
    this.scene.add(object);
    this.fit();
  }

  async render(): Promise<void> {
    await this.ready;
    if (this.disposed) return;
    this.controls.update();
    this.renderPipeline.render();
  }

  async toDataURL(): Promise<string> {
    await this.ready;
    if (this.disposed) throw new Error('ModelViewer is disposed');
    const pixels = await this.captureFrame();
    const width = this.renderer.domElement.width;
    const height = this.renderer.domElement.height;
    const expectedLength = width * height * 4;
    if (pixels.length !== expectedLength) {
      throw new Error(
        `ModelViewer.toDataURL: unexpected pixel buffer length ${pixels.length}`,
      );
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Failed to acquire 2d canvas context');
    const data = new Uint8ClampedArray(pixels as Uint8Array);
    context.putImageData(new ImageData(data, width, height), 0, 0);
    return canvas.toDataURL('image/png');
  }

  /**
   * 抓取当前场景的一帧像素。
   *
   * RenderPipeline 内部的 PassNode 每帧只会把场景渲染一次（updateBeforeType = FRAME），
   * 若在动画循环已经渲染过的同一帧里再手动渲染一次，PassNode 会被跳过，采样到的是
   * 上一帧（也就是上一个模型）的画面，导致批量生成的缩略图整体错位一格。
   * 因此把抓取排到下一次动画循环回调里执行，保证它是该帧的第一次渲染。
   */
  private captureFrame(): Promise<Uint8Array> {
    return new Promise((resolve, reject) => {
      this.capture = () => {
        this.readCurrentFrame().then(resolve, reject);
      };
    });
  }

  private async readCurrentFrame(): Promise<Uint8Array> {
    const width = this.renderer.domElement.width;
    const height = this.renderer.domElement.height;
    const renderTarget = new THREE.RenderTarget(width, height, {
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      colorSpace: THREE.SRGBColorSpace,
      depthBuffer: true,
    });
    this.renderer.setRenderTarget(renderTarget);
    this.renderPipeline.render();
    this.renderer.setRenderTarget(null);
    const pixels = await this.renderer.readRenderTargetPixelsAsync(
      renderTarget,
      0,
      0,
      width,
      height,
    );
    renderTarget.dispose();
    return pixels as Uint8Array;
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    this.capture = null;
    await this.renderer.setAnimationLoop(null);
    this.observer?.disconnect();
    this.controls.dispose();
    if (this.object) disposeObject(this.object);
    this.environment?.dispose();
    this.renderPipeline.dispose();
    await this.renderer.dispose();
    this.renderer.domElement.remove();
    this.object = null;
  }

  private loop = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const delta = this.lastFrameTime ? Math.min((now - this.lastFrameTime) / 1000, 0.1) : 0;
    this.lastFrameTime = now;
    if (delta > 0) animateFlowTextures(this.scene, delta);
    const capture = this.capture;
    if (capture) {
      this.capture = null;
      capture();
      return;
    }
    this.controls.update();
    this.renderPipeline.render();
  };

  private resize(): void {
    const width = this.container.clientWidth || 1;
    const height = this.container.clientHeight || 1;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private fit(): void {
    if (!this.object) return;
    const maxSize = centerObject(this.object);
    const distance = maxSize * 2.2;

    this.camera.position.set(distance, maxSize * 1.2, distance);
    this.camera.near = maxSize / 1000;
    this.camera.far = maxSize * 100;
    this.camera.updateProjectionMatrix();

    this.controls.target.set(0, 0, 0);
    this.controls.minDistance = maxSize * 0.2;
    this.controls.maxDistance = maxSize * 20;
    this.controls.update();
  }
}

function centerObject(object: THREE.Object3D): number {
  const box = new THREE.Box3().setFromObject(object);
  if (box.isEmpty()) return 1;
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  object.position.sub(center);
  return Math.max(size.x, size.y, size.z, 0.001);
}

/**
 * 缩略图取景：按包围球计算相机距离，让模型尽量充满画面。
 *
 * 扁平标绘（管道 / 流光）在 45° 俯角下会缩成一条细线，改用更陡的俯角
 * 观察整体走向；距离由包围球半径与相机视场角反推，保证完整入镜。
 */
function frameThumbnailCamera(camera: THREE.PerspectiveCamera, object: THREE.Object3D): void {
  const box = new THREE.Box3().setFromObject(object);
  const size = box.getSize(new THREE.Vector3());
  const radius = Math.max(0.001, size.length() * 0.5);

  const flat = size.y < Math.max(size.x, size.z) * 0.2;
  const elevation = flat ? Math.PI * 0.33 : Math.PI * 0.25;
  const azimuth = Math.PI * 0.25;
  const horizontal = Math.cos(elevation);
  const direction = new THREE.Vector3(
    horizontal * Math.cos(azimuth),
    Math.sin(elevation),
    horizontal * Math.sin(azimuth),
  );

  const fov = (camera.fov * Math.PI) / 180;
  const distance = (radius / Math.sin(fov / 2)) * 1.08;
  camera.position.copy(direction.multiplyScalar(distance));
  camera.near = Math.max(0.001, radius / 1000);
  camera.far = radius * 100;
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
}

/**
 * 缩略图专用的叶片贴图处理：关闭 mipmap，改用线性过滤。
 *
 * 叶片材质靠 alphaTest 裁出叶形轮廓，而 mipmap 每降一级都会把透明像素
 * 平均进叶形里，透明度随之被稀释。缩略图只有 128px，一片叶子仅占几个像素，
 * 采样会落到 mipmap 高层，导致叶片被 alphaTest 整片裁掉——白蜡 / 白杨 /
 * 灌木这类叶形稀疏的树种就只剩枝干。关掉 mipmap 后每片叶子都按原图采样，
 * 小尺寸下也能保留完整叶形。贴图为库级单例，这里克隆一份再改，避免影响场景渲染。
 */
function clampLeafMipmaps(object: THREE.Object3D): void {
  object.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    materials.forEach((item) => {
      const material = item as THREE.MeshStandardMaterial;
      if (!material || !material.map || material.alphaTest <= 0) return;
      const map = material.map.clone();
      map.generateMipmaps = false;
      map.minFilter = THREE.LinearFilter;
      map.magFilter = THREE.LinearFilter;
      map.needsUpdate = true;
      material.map = map;
      material.needsUpdate = true;
    });
  });
}

function disposeObject(root: THREE.Object3D): void {
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    mesh.geometry?.dispose();
    const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(material)) material.forEach((item) => disposeMaterial(item));
    else if (material) disposeMaterial(material);
  });
}

function disposeMaterial(material: THREE.Material): void {
  const record = material as unknown as Record<string, unknown>;
  Object.values(record).forEach((value) => {
    if (value instanceof THREE.Texture) value.dispose();
  });
  material.dispose();
}

/**
 * 依据内置模型类型定义生成预览几何体。
 *
 * 逻辑与 SDK 的 objectBuilder 保持一致，但仅依赖类型默认参数与内置材质，
 * 无需场景模型与材质库，供资源库内置模型独立预览使用。
 * 标绘类模型可传入资源 config id，以预览该资源的贴图与配色。
 */
export function buildBuiltinModelObject(type: ModelType, resourceId?: string): THREE.Object3D {
  const definition = modelTypeDefinition(type);
  const params = definition.defaults;
  const material = new THREE.MeshStandardMaterial({
    color: definition.material.color,
    roughness: definition.material.roughness,
    metalness: definition.material.metalness,
  });
  if (type === 'water') {
    material.transparent = true;
    material.opacity = 0.72;
  }

  const num = (key: string, fallback: number): number => {
    const value = params[key];
    return Number.isFinite(value) ? value : fallback;
  };

  switch (type) {
    case 'box': {
      const width = num('width', 2);
      const height = num('height', 2);
      const depth = num('depth', 2);
      const geometry = new THREE.BoxGeometry(width, height, depth);
      geometry.translate(0, height / 2, 0);
      return new THREE.Mesh(geometry, material);
    }
    case 'sphere': {
      const radius = num('radius', 1.2);
      const segments = Math.max(8, Math.round(num('segments', 32)));
      const geometry = new THREE.SphereGeometry(radius, segments, Math.max(6, segments / 2));
      geometry.translate(0, radius, 0);
      return new THREE.Mesh(geometry, material);
    }
    case 'cylinder': {
      const radius = num('radius', 1);
      const height = num('height', 2.4);
      const segments = Math.max(8, Math.round(num('segments', 24)));
      const geometry = new THREE.CylinderGeometry(radius, radius, height, segments);
      geometry.translate(0, height / 2, 0);
      return new THREE.Mesh(geometry, material);
    }
    case 'cone': {
      const radius = num('radius', 1.2);
      const height = num('height', 2.6);
      const segments = Math.max(8, Math.round(num('segments', 24)));
      const geometry = new THREE.ConeGeometry(radius, height, segments);
      geometry.translate(0, height / 2, 0);
      return new THREE.Mesh(geometry, material);
    }
    case 'plane':
    case 'road': {
      const width = num('width', 6);
      const depth = num(type === 'road' ? 'length' : 'depth', type === 'road' ? 20 : 6);
      const geometry = new THREE.PlaneGeometry(width, depth, 1, 1);
      geometry.rotateX(-Math.PI / 2);
      return new THREE.Mesh(geometry, material);
    }
    case 'water': {
      const width = num('width', 14);
      const depth = num('depth', 14);
      const segments = Math.max(1, Math.round(num('segments', 32)));
      const geometry = new THREE.PlaneGeometry(width, depth, segments, segments);
      geometry.rotateX(-Math.PI / 2);
      return new THREE.Mesh(geometry, material);
    }
    case 'tree': {
      const trunkHeight = num('trunkHeight', 2.4);
      const crownRadius = num('crownRadius', 1.3);
      const layers = Math.max(1, Math.round(num('layers', 3)));
      const group = new THREE.Group();
      const trunkGeometry = new THREE.CylinderGeometry(
        crownRadius * 0.14,
        crownRadius * 0.2,
        trunkHeight,
        10,
      );
      trunkGeometry.translate(0, trunkHeight / 2, 0);
      group.add(
        new THREE.Mesh(
          trunkGeometry,
          new THREE.MeshStandardMaterial({ color: '#6f4c30', roughness: 0.95, metalness: 0 }),
        ),
      );
      for (let index = 0; index < layers; index += 1) {
        const radius = crownRadius * (1 - index * 0.18);
        const height = crownRadius * (1.4 - index * 0.12);
        const geometry = new THREE.ConeGeometry(radius, height, 12);
        geometry.translate(0, trunkHeight + height / 2 + index * height * 0.42, 0);
        group.add(new THREE.Mesh(geometry, material));
      }
      return group;
    }
    case 'fence':
    case 'pipe':
    case 'flowLine': {
      const config =
        (resourceId ? BUILTIN_RESOURCE_CATALOG.get(resourceId) : undefined) ??
        BUILTIN_RESOURCE_CATALOG.getByModelType(type);
      if (!config) return new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
      const configColor =
        typeof config.params.color === 'string' ? config.params.color : definition.material.color;
      const textureUrl = BUILTIN_RESOURCE_CATALOG.textureUrl(config);
      return BUILTIN_RESOURCE_CATALOG.buildObject(config, {
        points: defaultPlotPoints(type),
        color: configColor,
        roughness: definition.material.roughness,
        metalness: definition.material.metalness,
        texture: textureUrl ? loadExternalTexture(textureUrl) : null,
      });
    }
    case 'vegetationTree':
    case 'vegetationShrub':
    case 'vegetationGrass':
    case 'residential':
    case 'neoClassicalResidential':
    case 'commercialComplex':
    case 'mixedUseOffice':
    case 'loungeChair':
    case 'counter':
    case 'car':
    case 'hydrant':
    case 'streetlight':
    case 'trafficlight':
    case 'person':
    case 'trashcan': {
      const config =
        (resourceId ? BUILTIN_RESOURCE_CATALOG.get(resourceId) : undefined) ??
        BUILTIN_RESOURCE_CATALOG.getByModelType(type);
      if (!config) return new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
      // 参数只取资源自身 config，不能叠加类型默认值：
      // 类型默认值（如乔木的枝干层级 / 主枝数量 / 叶片密度）会覆盖树种预设，
      // 导致「大型松树」这类单层针叶树被强行长出多层枝干、叶片归零，
      // 与运行时 objectBuilder 只合并资源参数的行为不一致。
      return BUILTIN_RESOURCE_CATALOG.buildObject(
        { ...config, params: { ...config.params } },
        {
          color: definition.material.color,
          roughness: definition.material.roughness,
          metalness: definition.material.metalness,
          texture: null,
        },
      );
    }
    default:
      return new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
  }
}

export async function renderAssetThumbnail(
  asset: AssetSummary,
  size = 256,
): Promise<string> {
  const container = document.createElement('div');
  container.style.cssText = `position:fixed;left:-10000px;top:0;width:${size}px;height:${size}px;`;
  document.body.appendChild(container);

  const viewer = new ModelViewer(container, {
    width: size,
    height: size,
  });

  try {
    const object = await loadModelObject(asset.uri, asset.ext);
    viewer.scene.add(object);

    const maxSize = centerObject(object);
    const distance = maxSize * 1.9;
    // 标准 45 度鸟瞰视角：水平偏移与俯视高度相等，斜向俯视模型。
    viewer.camera.position.set(distance, distance * Math.SQRT2, distance);
    viewer.camera.near = maxSize / 1000;
    viewer.camera.far = maxSize * 100;
    viewer.camera.lookAt(0, 0, 0);
    viewer.camera.updateProjectionMatrix();

    return await viewer.toDataURL();
  } finally {
    await viewer.dispose();
    container.remove();
  }
}

/** 内置模型缩略图缓存，避免组件反复挂载时重复生成。 */
const builtinThumbCache = new Map<string, string>();

/** 缩略图请求项：可直接传模型类型，也可携带资源 config id 以区分同类不同资源。 */
export type ThumbnailSpec =
  | ModelType
  | { key: string; type: ModelType; resourceId?: string };

/**
 * 批量生成内置模型（含标绘模型）的 45 度鸟瞰缩略图。
 * 复用同一个 WebGPU 上下文，逐个渲染并截图，返回 key -> dataURL 映射。
 * 已生成过的 key 会直接命中缓存，不再重复渲染。
 */
export async function renderBuiltinModelThumbnails(
  specs: ThumbnailSpec[],
  size = 128,
): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  const pending: { key: string; type: ModelType; resourceId?: string }[] = [];
  for (const spec of specs) {
    const item = typeof spec === 'string' ? { key: spec, type: spec } : spec;
    const cached = builtinThumbCache.get(item.key);
    if (cached) result[item.key] = cached;
    else pending.push(item);
  }
  if (pending.length === 0) return result;

  const container = document.createElement('div');
  container.style.cssText = `position:fixed;left:-10000px;top:0;width:${size}px;height:${size}px;`;
  document.body.appendChild(container);

  const viewer = new ModelViewer(container, {
    width: size,
    height: size,
  });

  try {
    for (const item of pending) {
      const object = buildBuiltinModelObject(item.type, item.resourceId);
      clampLeafMipmaps(object);
      viewer.scene.add(object);

      centerObject(object);
      frameThumbnailCamera(viewer.camera, object);

      const dataUrl = await viewer.toDataURL();
      result[item.key] = dataUrl;
      builtinThumbCache.set(item.key, dataUrl);

      viewer.scene.remove(object);
      disposeObject(object);
    }
  } finally {
    await viewer.dispose();
    container.remove();
  }
  return result;
}