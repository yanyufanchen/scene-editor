import * as THREE from 'three';
import {
  defaultPlotPoints,
  isBuildingModelType,
  isFurnitureModelType,
  isPlotModelType,
  isVegetationModelType,
  modelTypeDefinition,
  roadNetworkOf,
  roadProfileFromConfig,
  type AssetSummary,
  type PlotDrawMode,
  type SceneModel,
} from '@scene/shared';
import type { MaterialLibrary } from '../core/materials';
import { loadModelObject } from '../core/modelLoader';
import { BUILTIN_RESOURCE_CATALOG } from '../library/ResourceCatalog';
import { loadExternalTexture } from './utils/plotTextures';
import { buildRoadNetworkObject } from './road/roadNetworkGeometry';

export interface BuildContext {
  materials: MaterialLibrary;
  assetIndex?: AssetSummary[];
  /** 地形高度采样：道路 / 人行道等贴地模型按路径贴合地形。 */
  sampleHeight?: ((x: number, z: number) => number) | null;
}

export interface BuildOutcome {
  object: THREE.Object3D;
  error?: string;
}

function num(params: Record<string, number>, key: string, fallback: number): number {
  const value = params[key];
  return Number.isFinite(value) ? value : fallback;
}

function markOwned(material: THREE.Material): THREE.Material {
  material.userData.__owned = true;
  return material;
}

function trunkMaterial(): THREE.Material {
  return markOwned(
    new THREE.MeshStandardMaterial({ color: '#6f4c30', roughness: 0.95, metalness: 0 }),
  );
}

function buildTree(model: SceneModel, materials: MaterialLibrary): THREE.Object3D {
  const definition = modelTypeDefinition('tree');
  const trunkHeight = num(model.params, 'trunkHeight', definition.defaults.trunkHeight);
  const crownRadius = num(model.params, 'crownRadius', definition.defaults.crownRadius);
  const layers = Math.max(1, Math.round(num(model.params, 'layers', definition.defaults.layers)));
  const group = new THREE.Group();
  const shared = materials.getThreeMaterial(model.materialId);
  const crown = shared ?? materials.resolveForModel(model);

  const trunkGeometry = new THREE.CylinderGeometry(
    crownRadius * 0.14,
    crownRadius * 0.2,
    trunkHeight,
    10,
  );
  trunkGeometry.translate(0, trunkHeight / 2, 0);
  const trunk = new THREE.Mesh(trunkGeometry, shared ?? trunkMaterial());
  group.add(trunk);

  for (let index = 0; index < layers; index += 1) {
    const radius = crownRadius * (1 - index * 0.18);
    const height = crownRadius * (1.4 - index * 0.12);
    const geometry = new THREE.ConeGeometry(radius, height, 12);
    geometry.translate(0, trunkHeight + height / 2 + index * height * 0.42, 0);
    group.add(new THREE.Mesh(geometry, crown));
  }

  return group;
}

function buildFlatPlane(
  model: SceneModel,
  material: THREE.Material,
): THREE.Object3D {
  const definition = modelTypeDefinition(model.type);
  const width = num(model.params, 'width', definition.defaults.width ?? 6);
  const depth = num(model.params, model.type === 'road' ? 'length' : 'depth', definition.defaults.depth ?? 6);
  const segments = Math.max(1, Math.round(num(model.params, 'segments', 1)));
  const geometry = new THREE.PlaneGeometry(width, depth, segments, segments);
  geometry.rotateX(-Math.PI / 2);
  return new THREE.Mesh(geometry, material);
}

function buildPrimitive(model: SceneModel, material: THREE.Material): THREE.Object3D | null {
  const definition = modelTypeDefinition(model.type);
  switch (model.type) {
    case 'box': {
      const width = num(model.params, 'width', definition.defaults.width);
      const height = num(model.params, 'height', definition.defaults.height);
      const depth = num(model.params, 'depth', definition.defaults.depth);
      const geometry = new THREE.BoxGeometry(width, height, depth);
      geometry.translate(0, height / 2, 0);
      return new THREE.Mesh(geometry, material);
    }
    case 'sphere': {
      const radius = num(model.params, 'radius', definition.defaults.radius);
      const segments = Math.max(8, Math.round(num(model.params, 'segments', definition.defaults.segments)));
      const geometry = new THREE.SphereGeometry(radius, segments, Math.max(6, segments / 2));
      geometry.translate(0, radius, 0);
      return new THREE.Mesh(geometry, material);
    }
    case 'cylinder': {
      const radius = num(model.params, 'radius', definition.defaults.radius);
      const height = num(model.params, 'height', definition.defaults.height);
      const segments = Math.max(8, Math.round(num(model.params, 'segments', definition.defaults.segments)));
      const geometry = new THREE.CylinderGeometry(radius, radius, height, segments);
      geometry.translate(0, height / 2, 0);
      return new THREE.Mesh(geometry, material);
    }
    case 'cone': {
      const radius = num(model.params, 'radius', definition.defaults.radius);
      const height = num(model.params, 'height', definition.defaults.height);
      const segments = Math.max(8, Math.round(num(model.params, 'segments', definition.defaults.segments)));
      const geometry = new THREE.ConeGeometry(radius, height, segments);
      geometry.translate(0, height / 2, 0);
      return new THREE.Mesh(geometry, material);
    }
    case 'plane':
    case 'road':
    case 'water':
      return buildFlatPlane(model, material);
    default:
      return null;
  }
}

function plotPointsOf(model: SceneModel): { x: number; z: number }[] {
  const points = model.points && model.points.length >= 2 ? model.points : defaultPlotPoints(model.type);
  return points;
}

/**
 * 标绘对象构建：优先使用模型引用的资源 config（resourceId），
 * 未指定时回退到该模型类型的默认资源；合并场景参数后交给参数模型组件。
 */
function plotDrawModeOf(model: SceneModel): PlotDrawMode {
  return model.props?.drawMode === 'line' ? 'line' : 'curve';
}

/** 路段焊接外延量（米）：与相邻路段共享节点时自动外延，避免转角缺口。 */
function plotJointOf(model: SceneModel, key: 'jointStart' | 'jointEnd'): number | undefined {
  const value = model.props?.[key];
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
}

function buildPlotObject(
  model: SceneModel,
  base: THREE.Material,
  context: BuildContext,
): THREE.Object3D | null {
  // 路网模型：节点 + 边沉淀为单个模型，几何由节点与边重建（路口自动生成）
  const network = roadNetworkOf(model);
  if (network) {
    const standard = base as THREE.MeshStandardMaterial;
    const color = standard.color ? '#' + standard.color.getHexString() : undefined;
    // 默认剖面来自资源 config：样式差异只由 configJson 维护
    const config =
      (model.resourceId ? BUILTIN_RESOURCE_CATALOG.get(model.resourceId) : undefined) ??
      BUILTIN_RESOURCE_CATALOG.getByModelType(model.type);
    const profile = roadProfileFromConfig(
      config ?? { type: model.type === 'sidewalk' ? 'Sidewalk' : 'Road' },
    );
    return buildRoadNetworkObject({
      network,
      kind: model.type === 'sidewalk' ? 'sidewalk' : 'road',
      width: profile.width,
      lanes: profile.lanes,
      height: profile.topHeight,
      curbWidth: profile.curbWidth,
      color: color && color.toLowerCase() !== '#ffffff' ? color : undefined,
      roughness: standard.roughness,
      metalness: standard.metalness,
      sampleHeight: context.sampleHeight ?? null,
    });
  }
  const config =
    (model.resourceId ? BUILTIN_RESOURCE_CATALOG.get(model.resourceId) : undefined) ??
    BUILTIN_RESOURCE_CATALOG.getByModelType(model.type);
  if (!config) return null;
  const standard = base as THREE.MeshStandardMaterial;
  const color = `#${standard.color?.getHexString() ?? 'ffffff'}`;
  const merged = { ...config, params: { ...config.params, ...model.params } };
  const textureUrl = BUILTIN_RESOURCE_CATALOG.textureUrl(config);
  return BUILTIN_RESOURCE_CATALOG.buildObject(merged, {
    points: plotPointsOf(model),
    color,
    roughness: standard?.roughness,
    metalness: standard?.metalness,
    texture: textureUrl ? loadExternalTexture(textureUrl) : null,
    sampleHeight: context.sampleHeight ?? null,
    drawMode: plotDrawModeOf(model),
    jointStart: plotJointOf(model, 'jointStart'),
    jointEnd: plotJointOf(model, 'jointEnd'),
  });
}

/**
 * 建筑对象构建：优先使用模型引用的资源 config（resourceId），
 * 未指定时回退到该模型类型的默认资源；场景参数覆盖资源参数后
 * 交给建筑组件，由组件按参数重新生成体量与程序化立面贴图。
 */
function buildBuildingObject(model: SceneModel, base: THREE.Material): THREE.Object3D | null {
  const config =
    (model.resourceId ? BUILTIN_RESOURCE_CATALOG.get(model.resourceId) : undefined) ??
    BUILTIN_RESOURCE_CATALOG.getByModelType(model.type);
  if (!config) return null;
  const standard = base as THREE.MeshStandardMaterial;
  const merged = { ...config, params: { ...config.params, ...model.params } };
  return BUILTIN_RESOURCE_CATALOG.buildObject(merged, {
    points: [],
    color: `#${standard.color?.getHexString() ?? 'ffffff'}`,
    roughness: standard?.roughness,
    metalness: standard?.metalness,
    texture: null,
  });
}

/**
 * 植被对象构建：优先使用模型引用的资源 config（resourceId），
 * 未指定时回退到该模型类型的默认资源；场景参数覆盖资源参数后
 * 交给植被组件，由组件按参数重新生成枝干、叶簇与草皮。
 */
function buildVegetationObject(model: SceneModel, base: THREE.Material): THREE.Object3D | null {
  const config =
    (model.resourceId ? BUILTIN_RESOURCE_CATALOG.get(model.resourceId) : undefined) ??
    BUILTIN_RESOURCE_CATALOG.getByModelType(model.type);
  if (!config) return null;
  const standard = base as THREE.MeshStandardMaterial;
  const merged = { ...config, params: { ...config.params, ...model.params } };
  return BUILTIN_RESOURCE_CATALOG.buildObject(merged, {
    points: [],
    color: standard?.color ? `#${standard.color.getHexString()}` : undefined,
    texture: null,
  });
}

/**
 * 家具对象构建：优先使用模型引用的资源 config（resourceId），
 * 未指定时回退到该模型类型的默认资源；场景参数覆盖资源参数后
 * 交给家具组件，由组件按参数重新生成躺椅 / 柜台 / 汽车等配景。
 */
function buildFurnitureObject(model: SceneModel, base: THREE.Material): THREE.Object3D | null {
  const config =
    (model.resourceId ? BUILTIN_RESOURCE_CATALOG.get(model.resourceId) : undefined) ??
    BUILTIN_RESOURCE_CATALOG.getByModelType(model.type);
  if (!config) return null;
  const standard = base as THREE.MeshStandardMaterial;
  const merged = { ...config, params: { ...config.params, ...model.params } };
  return BUILTIN_RESOURCE_CATALOG.buildObject(merged, {
    points: [],
    color: standard?.color ? `#${standard.color.getHexString()}` : undefined,
    texture: null,
  });
}

function placeholder(material: THREE.Material): THREE.Object3D {
  const geometry = new THREE.BoxGeometry(1.2, 1.2, 1.2);
  geometry.translate(0, 0.6, 0);
  return new THREE.Mesh(geometry, material);
}

function extOf(uri: string | null, assetIndex?: AssetSummary[]): string {
  if (!uri) return '';
  const asset = assetIndex?.find((item) => item.uri === uri);
  if (asset) return asset.ext;
  const match = uri.match(/\.(glb|gltf|obj)(?:$|\?)/i);
  return match ? `.${match[1].toLowerCase()}` : '';
}

export async function buildModelObject(
  model: SceneModel,
  context: BuildContext,
): Promise<BuildOutcome> {
  const material = context.materials.resolveForModel(model);
  let object: THREE.Object3D;
  let error: string | undefined;

  if (model.type === 'tree') {
    object = buildTree(model, context.materials);
  } else if (isPlotModelType(model.type)) {
    object = buildPlotObject(model, material, context) ?? placeholder(material);
  } else if (isBuildingModelType(model.type)) {
    object = buildBuildingObject(model, material) ?? placeholder(material);
  } else if (isVegetationModelType(model.type)) {
    object = buildVegetationObject(model, material) ?? placeholder(material);
  } else if (isFurnitureModelType(model.type)) {
    object = buildFurnitureObject(model, material) ?? placeholder(material);
  } else if (model.type === 'model') {
    const ext = extOf(model.assetId, context.assetIndex);
    if (model.assetId && ext) {
      try {
        object = await loadModelObject(model.assetId, ext);
        const override = context.materials.getThreeMaterial(model.materialId);
        if (override) {
          object.traverse((child) => {
            const mesh = child as THREE.Mesh;
            if (mesh.isMesh) mesh.material = override;
          });
        }
      } catch (reason) {
        object = placeholder(material);
        error = (reason as Error)?.message ?? '模型加载失败';
      }
    } else {
      object = placeholder(material);
      error = '模型资源缺失';
    }
  } else {
    object = buildPrimitive(model, material) ?? placeholder(material);
  }

  object.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (!mesh.material) mesh.material = material;
    if (!mesh.userData?.__noCastShadow) mesh.castShadow = true;
    mesh.receiveShadow = true;
  });

  applyTransform(object, model);
  object.userData.modelId = model.id;
  return { object, error };
}

export function applyTransform(object: THREE.Object3D, model: SceneModel): void {
  const transform = model.transform;
  object.position.set(transform.position.x, transform.position.y, transform.position.z);
  object.rotation.set(
    THREE.MathUtils.degToRad(transform.rotation.x),
    THREE.MathUtils.degToRad(transform.rotation.y),
    THREE.MathUtils.degToRad(transform.rotation.z),
  );
  object.scale.set(transform.scale.x, transform.scale.y, transform.scale.z);
  object.visible = model.visible;
  object.updateMatrixWorld(true);
}

export function disposeModelObject(object: THREE.Object3D): void {
  object.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    if (mesh instanceof THREE.InstancedMesh) mesh.dispose();
    const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (!material) return;
    const list = Array.isArray(material) ? material : [material];
    list.forEach((item) => {
      const textures = item.userData?.__textures as THREE.Texture[] | undefined;
      textures?.forEach((texture) => texture.dispose());
      if (item.userData?.__owned) item.dispose();
    });
  });
}

export function computeBounds(objects: THREE.Object3D[]): THREE.Box3 {
  const box = new THREE.Box3();
  objects.forEach((object) => box.expandByObject(object));
  return box;
}