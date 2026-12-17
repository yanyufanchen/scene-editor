import {
  MODEL_TYPE_DEFINITIONS,
  TERRAIN_NODE_ID,
  defaultPlotPoints,
  isPlotModelType,
  modelTypeDefinition,
} from './constants';
import type {
  CameraSettings,
  EditorViewState,
  ModelType,
  SceneGlobalConfig,
  SceneJSON,
  SceneMaterial,
  SceneModel,
  TerrainState,
} from './types/scene';
import { SCENE_FORMAT_VERSION } from './types/scene';

export function createId(prefix: string): string {
  const uuid = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(16).slice(2);
  return `${prefix}_${uuid.replace(/-/g, '').slice(0, 12)}`;
}

export function createDefaultCamera(): CameraSettings {
  return {
    // 低机位平视：机位高 15 米、距原点约 100 米，视线下压约 8.5°，
    // 画面下三分之二是贴地平原，地平线附近露出外围的环形山体。
    position: { x: 2.5, y: 2.3, z: 25 },
    target: { x: 0, y: 0, z: 0 },
    fov: 50,
    near: 0.1,
    far: 5000,
  };
}

export function createDefaultGlobalConfig(): SceneGlobalConfig {
  return {
    scene: {
      worldSize: 1000,
      axesHelper: true,
      background: '#1b1e24',
      ambient: { color: '#ffffff', intensity: 0.5 },
      fog: {
        enabled: true,
        color: '#c8d8e8',
        density: 0.0016,
        height: 0,
        falloff: 0.02,
        start: 40,
      },
    },
    sky: {
      kind: 'physical',
      color: '#8fb8de',
      topColor: '#5b8fc9',
      bottomColor: '#dfe9f2',
    },
    sun: {
      timeOfDay: 9.5,
      azimuth: 135,
      elevation: 45,
      intensity: 2.4,
      color: '#fff4e0',
      shadow: true,
    },
    camera: createDefaultCamera(),
    controls: {
      enableDamping: true,
      dampingFactor: 0.08,
      minDistance: 1.5,
      maxDistance: 900,
      maxPolarAngle: Math.PI * 0.495,
      zoomSpeed: 1,
      rotateSpeed: 1,
      panSpeed: 1,
      autoRotate: false,
      autoRotateSpeed: 0.6,
    },
    renderer: {
      quality: 'high',
      exposure: 1,
      tonemapping: 'ACESFilmic',
      shadowMapSize: 2048,
      antialias: true,
      pixelRatio: 2,
    },
  };
}

export function createDefaultMaterial(overrides: Partial<SceneMaterial> = {}): SceneMaterial {
  return {
    id: createId('mat'),
    name: '默认材质',
    type: 'MeshStandardMaterial',
    color: '#c9d1d9',
    roughness: 0.6,
    metalness: 0.05,
    opacity: 1,
    emissive: '#000000',
    wireframe: false,
    flatShading: false,
    maps: {},
    ...overrides,
  };
}

export interface CreateModelOptions {
  id?: string;
  name?: string;
  position?: { x: number; y: number; z: number };
  materialId?: string | null;
  assetId?: string | null;
  params?: Record<string, number>;
  points?: { x: number; z: number }[];
  resourceId?: string;
  props?: Record<string, unknown>;
}

export function createDefaultModel(
  type: ModelType,
  options: CreateModelOptions = {},
): SceneModel {
  const definition = modelTypeDefinition(type);
  const isPlot = isPlotModelType(type);
  return {
    id: options.id ?? createId('obj'),
    name: options.name ?? definition.label,
    type,
    visible: true,
    locked: false,
    transform: {
      position: { ...definition.transform.position, ...options.position },
      rotation: { ...definition.transform.rotation },
      scale: { ...definition.transform.scale },
    },
    materialId: options.materialId ?? null,
    assetId: options.assetId ?? null,
    params: { ...definition.defaults, ...options.params },
    ...(isPlot ? { points: options.points ?? defaultPlotPoints(type) } : {}),
    ...(options.resourceId ? { resourceId: options.resourceId } : {}),
    ...(options.props ? { props: options.props } : {}),
  };
}

export interface CreateSceneOptions {
  id?: string;
  withDemoContent?: boolean;
}

export interface TerrainStateOptions {
  enabled?: boolean;
  heightScale?: number;
  plainRatio?: number;
}

/** 地形默认参数：与 three 的 TerrainGenerator 默认值对齐，分段数提高以便刷子编辑。 */
export function createDefaultTerrainState(
  size = 1000,
  options: TerrainStateOptions = {},
): TerrainState {
  return {
    enabled: options.enabled ?? false,
    seed: 1,
    size,
    heightScale: options.heightScale ?? 65,
    erosion: 0.7,
    segments: 256,
    plainRatio: options.plainRatio ?? 0,
    strokes: [],// 地形的边框
  };
}

export function createDefaultScene(
  name: string,
  options: CreateSceneOptions = {},
): SceneJSON {
  const now = new Date().toISOString();
  const material = createDefaultMaterial();
  const box = createDefaultModel('box', {
    name: '立方体',
    materialId: material.id,
  });
  const globalConfig = createDefaultGlobalConfig();
  const worldSize = globalConfig.scene.worldSize;
  // 地形铺满整个世界，雾密度按世界尺寸换算：原密度只适合小场景，
  // 在 1000 单位的世界里会把远处的山体整片糊成天空色。
  globalConfig.scene.fog.density = 0.32 / worldSize;
  globalConfig.controls.maxDistance = Math.max(globalConfig.controls.maxDistance, worldSize * 1.6);

  return {
    version: SCENE_FORMAT_VERSION,
    meta: {
      id: options.id ?? createId('scene'),
      name,
      desc: '',
      createdAt: now,
      updatedAt: now,
    },
    globalConfig,
    models: options.withDemoContent === false ? [] : [box],
    materials: options.withDemoContent === false ? [] : [material],
    // 新建场景自带一块地形：中间 60% 压平成贴地平原，外围隆起成起伏的山体，
    // 平原可直接摆放模型，山体则充当场景的天然边界。
    terrain: createDefaultTerrainState(globalConfig.scene.worldSize, {
      enabled: true,
      heightScale: 65,
      plainRatio: 0.6,
    }),
  };
}

export function createDefaultViewState(json: SceneJSON): EditorViewState {
  return {
    // 空场景只有地形时直接选中地形，属性面板立刻进入地形编辑界面。
    selection: json.models[0]?.id ?? (json.terrain?.enabled ? TERRAIN_NODE_ID : null),
    tool: 'select',
    camera: { ...json.globalConfig.camera },
  };
}

export function modelTypeLabel(type: ModelType): string {
  return MODEL_TYPE_DEFINITIONS.find((item) => item.type === type)?.label ?? type;
}