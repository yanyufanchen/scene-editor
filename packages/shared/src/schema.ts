import { z } from 'zod';
import { MODEL_TYPE_DEFINITIONS } from './constants';
import { createDefaultGlobalConfig, createDefaultMaterial, createId } from './defaults';
import { MATERIAL_TYPES, SCENE_FORMAT_VERSION } from './types/scene';
import type {
  EditorViewState,
  ModelType,
  SceneGlobalConfig,
  SceneJSON,
  SceneMaterial,
  SceneModel,
  Transform,
} from './types/scene';

const vec3Schema = z.object({ x: z.number(), y: z.number(), z: z.number() });

const transformSchema = z.object({
  position: vec3Schema,
  rotation: vec3Schema,
  scale: vec3Schema,
});

const materialSchema = z
  .object({
    id: z.string().min(1),
    name: z.string(),
    type: z.string(),
    color: z.string(),
    roughness: z.number(),
    metalness: z.number(),
    opacity: z.number().optional(),
    emissive: z.string().optional(),
    wireframe: z.boolean().optional(),
    flatShading: z.boolean().optional(),
    maps: z.record(z.string(), z.string()).default({}),
  })
  .passthrough();

const modelSchema = z
  .object({
    id: z.string().min(1),
    name: z.string(),
    type: z.string(),
    visible: z.boolean().default(true),
    locked: z.boolean().default(false),
    transform: transformSchema,
    materialId: z.string().nullable().default(null),
    assetId: z.string().nullable().default(null),
    params: z.record(z.string(), z.number()).default({}),
    points: z.array(z.object({ x: z.number(), z: z.number() })).optional(),
    resourceId: z.string().optional(),
    props: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

const cameraSchema = z.object({
  position: vec3Schema,
  target: vec3Schema,
  fov: z.number().positive(),
  near: z.number().positive(),
  far: z.number().positive(),
});

const globalConfigSchema = z
  .object({
    scene: z.object({
      worldSize: z.number().positive(),
      axesHelper: z.boolean().default(true),
      background: z.string(),
      ambient: z.object({ color: z.string(), intensity: z.number() }),
      fog: z.object({
        enabled: z.boolean(),
        color: z.string(),
        density: z.number(),
        height: z.number(),
        falloff: z.number(),
        start: z.number(),
      }),
    }),
    sky: z.object({
      kind: z.enum(['color', 'gradient', 'physical']),
      color: z.string(),
      topColor: z.string(),
      bottomColor: z.string(),
    }),
    sun: z.object({
      timeOfDay: z.number().optional(),
      azimuth: z.number(),
      elevation: z.number(),
      intensity: z.number(),
      color: z.string(),
      shadow: z.boolean(),
    }),
    camera: cameraSchema,
    controls: z.object({
      enableDamping: z.boolean(),
      dampingFactor: z.number(),
      minDistance: z.number(),
      maxDistance: z.number(),
      maxPolarAngle: z.number(),
      zoomSpeed: z.number(),
      rotateSpeed: z.number(),
      panSpeed: z.number(),
      autoRotate: z.boolean(),
      autoRotateSpeed: z.number(),
    }),
    renderer: z.object({
      quality: z.enum(['high', 'medium', 'low']),
      exposure: z.number(),
      tonemapping: z.enum(['ACESFilmic', 'Linear', 'None']),
      shadowMapSize: z.number(),
      antialias: z.boolean(),
      pixelRatio: z.number(),
    }),
  })
  .passthrough();

const terrainStrokeSchema = z.object({
  mode: z.enum(['raise', 'lower', 'smooth', 'flatten']),
  x: z.number(),
  z: z.number(),
  radius: z.number().positive(),
  strength: z.number(),
  target: z.number().optional(),
});

const terrainSchema = z
  .object({
    enabled: z.boolean().default(false),
    seed: z.number().default(1),
    size: z.number().positive().default(1000),
    heightScale: z.number().default(65),
    erosion: z.number().default(0.7),
    segments: z.number().int().positive().default(256),
    plainRatio: z.number().min(0).max(0.95).default(0),
    strokes: z.array(terrainStrokeSchema).default([]),
  })
  .passthrough();

export const sceneJsonSchema = z
  .object({
    version: z.number().int().min(1),
    meta: z.object({
      id: z.string().min(1),
      name: z.string(),
      desc: z.string().default(''),
      createdAt: z.string(),
      updatedAt: z.string(),
      cover: z.string().optional(),
    }),
    globalConfig: globalConfigSchema,
    models: z.array(modelSchema),
    materials: z.array(materialSchema),
    terrain: terrainSchema.optional(),
  })
  .passthrough();

export const editorViewStateSchema = z
  .object({
    selection: z.string().nullable(),
    tool: z.enum(['select', 'translate', 'rotate', 'scale', 'terrain']),
    camera: cameraSchema,
  })
  .passthrough();

export function parseSceneJson(input: unknown): SceneJSON {
  return sceneJsonSchema.parse(input) as unknown as SceneJSON;
}

export function parseEditorViewState(input: unknown): EditorViewState {
  return editorViewStateSchema.parse(input) as unknown as EditorViewState;
}

export function safeParseSceneJson(
  input: unknown,
): { ok: true; json: SceneJSON } | { ok: false; issues: string[] } {
  const result = sceneJsonSchema.safeParse(input);
  if (result.success) return { ok: true, json: result.data as unknown as SceneJSON };
  return {
    ok: false,
    issues: result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
  };
}

type Migration = (json: Record<string, unknown>) => Record<string, unknown>;
type LegacyRecord = Record<string, unknown>;

const LEGACY_LAYERS = ['props', 'gardens', 'roads', 'water', 'vegetation', 'decals'] as const;
type LegacyLayer = (typeof LEGACY_LAYERS)[number];

const LEGACY_LAYER_LABELS: Record<LegacyLayer, string> = {
  props: '道具',
  gardens: '园艺',
  roads: '道路',
  water: '水体',
  vegetation: '植被',
  decals: '贴花',
};

const LEGACY_LAYER_TYPES: Record<LegacyLayer, ModelType> = {
  props: 'box',
  gardens: 'box',
  roads: 'road',
  water: 'water',
  vegetation: 'tree',
  decals: 'plane',
};

const SKY_KINDS = ['color', 'gradient', 'physical'] as const;
const TONEMAPPINGS = ['ACESFilmic', 'Linear', 'None'] as const;
const QUALITIES = ['high', 'medium', 'low'] as const;

function recordOf(value: unknown): LegacyRecord {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as LegacyRecord)
    : {};
}

function numberOf(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function booleanOf(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function stringOf(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value : fallback;
}

function vec3Of(value: unknown, fallback: { x: number; y: number; z: number }) {
  const record = recordOf(value);
  return {
    x: numberOf(record.x, fallback.x),
    y: numberOf(record.y, fallback.y),
    z: numberOf(record.z, fallback.z),
  };
}

function rotationOf(value: unknown) {
  const record = recordOf(value);
  const raw = {
    x: numberOf(record.x, 0),
    y: numberOf(record.y, 0),
    z: numberOf(record.z, 0),
  };
  const magnitude = Math.max(Math.abs(raw.x), Math.abs(raw.y), Math.abs(raw.z));
  if (magnitude > 12.6) return raw;
  const toDegrees = (input: number) => Math.round((input * 180) / Math.PI * 1000) / 1000;
  return { x: toDegrees(raw.x), y: toDegrees(raw.y), z: toDegrees(raw.z) };
}

function scaleOf(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return { x: value, y: value, z: value };
  }
  return vec3Of(value, { x: 1, y: 1, z: 1 });
}

function modelTypeDefinitionOf(type: ModelType) {
  return MODEL_TYPE_DEFINITIONS.find((entry) => entry.type === type);
}

function legacyAssetUri(item: LegacyRecord): string | null {
  const sources = [
    item.asset,
    item.assetUri,
    item.uri,
    item.url,
    item.src,
    item.file,
    item.model,
  ];
  for (const source of sources) {
    if (typeof source === 'string' && source.trim()) return source;
    const nested = recordOf(source);
    const candidate = nested.uri ?? nested.url ?? nested.src ?? nested.path;
    if (typeof candidate === 'string' && candidate.trim()) return candidate;
  }
  const assetId = item.assetId;
  if (typeof assetId === 'string' && assetId.trim()) {
    return assetId.startsWith('asset://') ? assetId : `asset://${assetId}`;
  }
  return null;
}

function legacyModelType(layer: LegacyLayer, item: LegacyRecord): ModelType {
  const explicit = item.type ?? item.kind;
  if (
    typeof explicit === 'string' &&
    MODEL_TYPE_DEFINITIONS.some((entry) => entry.type === explicit)
  ) {
    return explicit as ModelType;
  }
  if (layer === 'props' && legacyAssetUri(item)) return 'model';
  return LEGACY_LAYER_TYPES[layer];
}

function legacyParams(type: ModelType, item: LegacyRecord): Record<string, number> {
  const definition = modelTypeDefinitionOf(type);
  const params: Record<string, number> = { ...(definition?.defaults ?? {}) };
  const source = recordOf(item.params);
  Object.entries(source).forEach(([key, value]) => {
    if (typeof value === 'number' && Number.isFinite(value)) params[key] = value;
  });
  const numeric: LegacyRecord = {
    width: item.width,
    height: item.height,
    depth: item.depth,
    length: item.length,
    radius: item.radius,
  };
  Object.keys(params).forEach((key) => {
    const value = numeric[key];
    if (typeof value === 'number' && Number.isFinite(value)) params[key] = value;
  });
  return params;
}

function legacyTransform(item: LegacyRecord, defaultY: number): Transform {
  const nested = recordOf(item.transform);
  const positionSource = recordOf(nested.position ?? item.position ?? item.location);
  const inline = { x: item.x, y: item.y, z: item.z };
  const hasInline =
    typeof inline.x === 'number' || typeof inline.y === 'number' || typeof inline.z === 'number';

  let position = { x: 0, y: defaultY, z: 0 };
  if (Object.keys(positionSource).length > 0) {
    position = vec3Of(positionSource, position);
  } else if (hasInline) {
    position = {
      x: numberOf(inline.x, 0),
      y: numberOf(inline.y, defaultY),
      z: numberOf(inline.z, 0),
    };
  }

  return {
    position,
    rotation: rotationOf(nested.rotation ?? item.rotation),
    scale: scaleOf(nested.scale ?? item.scale),
  };
}

function normalizeMaps(value: unknown): SceneMaterial['maps'] {
  const record = recordOf(value);
  const maps: Record<string, string> = {};
  Object.entries(record).forEach(([key, item]) => {
    if (typeof item === 'string' && item.trim()) maps[key] = item;
  });
  return maps as SceneMaterial['maps'];
}

function isLegacyLayeredDoc(raw: LegacyRecord): boolean {
  if (Array.isArray(raw.models) && raw.models.length > 0) return false;
  if (Array.isArray(raw.models) && raw.globalConfig) return false;
  return (
    raw.terrain !== undefined ||
    raw.world !== undefined ||
    raw.presentation !== undefined ||
    raw.environment !== undefined ||
    LEGACY_LAYERS.some((key) => Array.isArray(raw[key]))
  );
}

function legacyGlobalConfig(raw: LegacyRecord): SceneGlobalConfig {
  const base = createDefaultGlobalConfig();
  const environment = recordOf(raw.environment);
  const sun = recordOf(environment.sun);
  const sky = recordOf(environment.sky);
  const fog = recordOf(environment.fog);
  const presentation = recordOf(raw.presentation);
  const camera = recordOf(presentation.camera);
  const terrain = recordOf(raw.terrain);
  const world = recordOf(raw.world);

  const rawSkyKind = sky.kind;
  const skyKind =
    rawSkyKind === 'clouds'
      ? 'physical'
      : SKY_KINDS.includes(rawSkyKind as (typeof SKY_KINDS)[number])
        ? (rawSkyKind as (typeof SKY_KINDS)[number])
        : 'gradient';
  const tonemapping = TONEMAPPINGS.includes(
    environment.tonemapping as (typeof TONEMAPPINGS)[number],
  )
    ? (environment.tonemapping as (typeof TONEMAPPINGS)[number])
    : base.renderer.tonemapping;
  const fogKind = typeof fog.kind === 'string' ? fog.kind : 'exp2';

  return {
    scene: {
      ...base.scene,
      worldSize: numberOf(terrain.size, numberOf(world.size, base.scene.worldSize)),
      fog: {
        ...base.scene.fog,
        enabled: fogKind !== 'none',
        color: stringOf(fog.color, base.scene.fog.color),
        density: numberOf(fog.density, base.scene.fog.density),
        height: numberOf(fog.height, base.scene.fog.height),
        falloff: numberOf(fog.falloff, base.scene.fog.falloff),
        start: numberOf(fog.start, base.scene.fog.start),
      },
    },
    sky: { ...base.sky, kind: skyKind },
    sun: {
      ...base.sun,
      timeOfDay: numberOf(sun.timeOfDay, base.sun.timeOfDay),
      azimuth: numberOf(sun.azimuth, base.sun.azimuth),
      elevation: numberOf(sun.elevation, base.sun.elevation),
      intensity: numberOf(sun.intensity, base.sun.intensity),
      color: stringOf(sun.color, base.sun.color),
      shadow: sun.shadow !== false,
    },
    camera: {
      position: vec3Of(camera.position, base.camera.position),
      target: vec3Of(camera.target, base.camera.target),
      fov: numberOf(camera.fov, base.camera.fov),
      near: numberOf(camera.near, base.camera.near),
      far: numberOf(camera.far, base.camera.far),
    },
    controls: { ...base.controls },
    renderer: {
      ...base.renderer,
      exposure: numberOf(environment.exposure, base.renderer.exposure),
      tonemapping,
    },
  };
}

function convertLegacyLayeredDoc(raw: LegacyRecord): LegacyRecord {
  const meta = recordOf(raw.meta);
  const now = new Date().toISOString();
  const models: SceneModel[] = [];
  const materials: SceneMaterial[] = [];

  const append = (
    name: string,
    type: ModelType,
    item: LegacyRecord,
    assetId: string | null,
  ): void => {
    const definition = modelTypeDefinitionOf(type);
    const material = createDefaultMaterial({
      name: `${name}材质`,
      color: stringOf(item.color, definition?.material.color ?? '#c9d1d9'),
      roughness: numberOf(item.roughness, definition?.material.roughness ?? 0.6),
      metalness: numberOf(item.metalness, definition?.material.metalness ?? 0.05),
      opacity: numberOf(item.opacity, 1),
    });
    materials.push(material);
    models.push({
      id: stringOf(item.id, createId('obj')),
      name,
      type,
      visible: item.visible !== false,
      locked: item.locked === true,
      transform: legacyTransform(item, definition?.transform.position.y ?? 0),
      materialId: material.id,
      assetId,
      params: legacyParams(type, item),
    });
  };

  const terrain = recordOf(raw.terrain);
  if (Object.keys(terrain).length > 0) {
    const size = numberOf(terrain.size, numberOf(recordOf(raw.world).size, 200));
    append('地形', 'plane', { width: size, depth: size }, null);
  }

  LEGACY_LAYERS.forEach((layer) => {
    const list = Array.isArray(raw[layer]) ? (raw[layer] as unknown[]) : [];
    list.forEach((entry, index) => {
      const item = recordOf(entry);
      const type = legacyModelType(layer, item);
      const name = stringOf(item.name, `${LEGACY_LAYER_LABELS[layer]} ${index + 1}`);
      append(name, type, item, type === 'model' ? legacyAssetUri(item) : null);
    });
  });

  return {
    version: 2,
    meta: {
      id: stringOf(meta.id, createId('scene')),
      name: stringOf(meta.name, '未命名场景'),
      desc: stringOf(meta.desc, ''),
      createdAt: stringOf(meta.createdAt, now),
      updatedAt: stringOf(meta.updatedAt, now),
      ...(typeof meta.cover === 'string' ? { cover: meta.cover } : {}),
    },
    globalConfig: legacyGlobalConfig(raw),
    models,
    materials,
  };
}

function ensureMaterial(entry: unknown): SceneMaterial {
  const record = recordOf(entry);
  const type = MATERIAL_TYPES.includes(record.type as (typeof MATERIAL_TYPES)[number])
    ? (record.type as SceneMaterial['type'])
    : 'MeshStandardMaterial';
  return {
    id: stringOf(record.id, createId('mat')),
    name: stringOf(record.name, '材质'),
    type,
    color: stringOf(record.color, '#c9d1d9'),
    roughness: numberOf(record.roughness, 0.6),
    metalness: numberOf(record.metalness, 0.05),
    opacity: numberOf(record.opacity, 1),
    emissive: stringOf(record.emissive, '#000000'),
    wireframe: record.wireframe === true,
    flatShading: record.flatShading === true,
    maps: normalizeMaps(record.maps),
  };
}

function ensureModel(entry: unknown): SceneModel {
  const record = recordOf(entry);
  const type =
    typeof record.type === 'string' &&
    MODEL_TYPE_DEFINITIONS.some((item) => item.type === record.type)
      ? (record.type as ModelType)
      : 'box';
  const definition = modelTypeDefinitionOf(type);
  const nested = recordOf(record.transform);
  return {
    id: stringOf(record.id, createId('obj')),
    name: stringOf(record.name, definition?.label ?? '模型'),
    type,
    visible: booleanOf(record.visible, true),
    locked: booleanOf(record.locked, false),
    transform: {
      position: vec3Of(nested.position, definition?.transform.position ?? { x: 0, y: 0, z: 0 }),
      rotation: vec3Of(nested.rotation, { x: 0, y: 0, z: 0 }),
      scale: scaleOf(nested.scale),
    },
    materialId: typeof record.materialId === 'string' ? record.materialId : null,
    assetId: typeof record.assetId === 'string' ? record.assetId : null,
    params: legacyParams(type, record),
  };
}

function ensureModernDefaults(raw: LegacyRecord): LegacyRecord {
  const base = createDefaultGlobalConfig();
  const config = recordOf(raw.globalConfig);
  const scene = recordOf(config.scene);
  const ambient = recordOf(scene.ambient);
  const fog = recordOf(scene.fog);
  const sky = recordOf(config.sky);
  const sun = recordOf(config.sun);
  const camera = recordOf(config.camera);
  const controls = recordOf(config.controls);
  const renderer = recordOf(config.renderer);

  const globalConfig: SceneGlobalConfig = {
    scene: {
      worldSize: numberOf(scene.worldSize, base.scene.worldSize),
      axesHelper: booleanOf(scene.axesHelper, base.scene.axesHelper),
      background: stringOf(scene.background, base.scene.background),
      ambient: {
        color: stringOf(ambient.color, base.scene.ambient.color),
        intensity: numberOf(ambient.intensity, base.scene.ambient.intensity),
      },
      fog: {
        enabled: booleanOf(fog.enabled, base.scene.fog.enabled),
        color: stringOf(fog.color, base.scene.fog.color),
        density: numberOf(fog.density, base.scene.fog.density),
        height: numberOf(fog.height, base.scene.fog.height),
        falloff: numberOf(fog.falloff, base.scene.fog.falloff),
        start: numberOf(fog.start, base.scene.fog.start),
      },
    },
    sky: {
      kind: SKY_KINDS.includes(sky.kind as (typeof SKY_KINDS)[number])
        ? (sky.kind as (typeof SKY_KINDS)[number])
        : base.sky.kind,
      color: stringOf(sky.color, base.sky.color),
      topColor: stringOf(sky.topColor, base.sky.topColor),
      bottomColor: stringOf(sky.bottomColor, base.sky.bottomColor),
    },
    sun: {
      timeOfDay: numberOf(sun.timeOfDay, base.sun.timeOfDay),
      azimuth: numberOf(sun.azimuth, base.sun.azimuth),
      elevation: numberOf(sun.elevation, base.sun.elevation),
      intensity: numberOf(sun.intensity, base.sun.intensity),
      color: stringOf(sun.color, base.sun.color),
      shadow: booleanOf(sun.shadow, base.sun.shadow),
    },
    camera: {
      position: vec3Of(camera.position, base.camera.position),
      target: vec3Of(camera.target, base.camera.target),
      fov: numberOf(camera.fov, base.camera.fov),
      near: numberOf(camera.near, base.camera.near),
      far: numberOf(camera.far, base.camera.far),
    },
    controls: {
      enableDamping: booleanOf(controls.enableDamping, base.controls.enableDamping),
      dampingFactor: numberOf(controls.dampingFactor, base.controls.dampingFactor),
      minDistance: numberOf(controls.minDistance, base.controls.minDistance),
      maxDistance: numberOf(controls.maxDistance, base.controls.maxDistance),
      maxPolarAngle: numberOf(controls.maxPolarAngle, base.controls.maxPolarAngle),
      zoomSpeed: numberOf(controls.zoomSpeed, base.controls.zoomSpeed),
      rotateSpeed: numberOf(controls.rotateSpeed, base.controls.rotateSpeed),
      panSpeed: numberOf(controls.panSpeed, base.controls.panSpeed),
      autoRotate: booleanOf(controls.autoRotate, base.controls.autoRotate),
      autoRotateSpeed: numberOf(controls.autoRotateSpeed, base.controls.autoRotateSpeed),
    },
    renderer: {
      quality: QUALITIES.includes(renderer.quality as (typeof QUALITIES)[number])
        ? (renderer.quality as (typeof QUALITIES)[number])
        : base.renderer.quality,
      exposure: numberOf(renderer.exposure, base.renderer.exposure),
      tonemapping: TONEMAPPINGS.includes(
        renderer.tonemapping as (typeof TONEMAPPINGS)[number],
      )
        ? (renderer.tonemapping as (typeof TONEMAPPINGS)[number])
        : base.renderer.tonemapping,
      shadowMapSize: numberOf(renderer.shadowMapSize, base.renderer.shadowMapSize),
      antialias: booleanOf(renderer.antialias, base.renderer.antialias),
      pixelRatio: numberOf(renderer.pixelRatio, base.renderer.pixelRatio),
    },
  };

  const meta = recordOf(raw.meta);
  const now = new Date().toISOString();

  return {
    version: SCENE_FORMAT_VERSION,
    meta: {
      id: stringOf(meta.id, createId('scene')),
      name: stringOf(meta.name, '未命名场景'),
      desc: stringOf(meta.desc, ''),
      createdAt: stringOf(meta.createdAt, now),
      updatedAt: stringOf(meta.updatedAt, now),
      ...(typeof meta.cover === 'string' ? { cover: meta.cover } : {}),
    },
    globalConfig,
    models: Array.isArray(raw.models) ? raw.models.map(ensureModel) : [],
    materials: Array.isArray(raw.materials) ? raw.materials.map(ensureMaterial) : [],
  };
}

export const migrations: Record<number, Migration> = {
  2: (raw) => (isLegacyLayeredDoc(raw) ? convertLegacyLayeredDoc(raw) : ensureModernDefaults(raw)),
  3: (raw) =>
    isLegacyLayeredDoc(raw)
      ? ensureModernDefaults(convertLegacyLayeredDoc(raw))
      : ensureModernDefaults(raw),
  // v3 -> v4：天空类型合并为单一物理天空（SkyMesh），移除已废弃的 clouds 类型与云层参数。
  4: (raw) => ensureModernDefaults(raw),
};

export function migrateSceneJson(raw: Record<string, unknown>): Record<string, unknown> {
  let current = raw;
  let version = Number(current.version ?? current.schemaVersion ?? 1);
  if (!Number.isFinite(version)) version = 1;
  while (version < SCENE_FORMAT_VERSION) {
    const next = version + 1;
    const migrate = migrations[next];
    current = migrate ? migrate(current) : current;
    current.version = next;
    version = next;
  }
  return current;
}