import type {
  CameraSettings,
  SceneGlobalConfig,
  SceneMaterial,
  SceneModel,
  Transform,
} from './scene';

export interface LoadProgressPayload {
  loaded: number;
  total: number;
  current: string;
}

export interface LoadErrorPayload {
  assetId: string;
  reason: string;
}

export interface LoadReport {
  ok: boolean;
  models: number;
  materials: number;
  errors: LoadErrorPayload[];
}

export interface RenderStatsPayload {
  fps: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
}

export interface SelectionPayload {
  id: string | null;
}

export interface TransformPayload {
  id: string;
  transform: Transform;
  before: Transform;
  phase: 'drag' | 'commit';
}

export interface SceneEventMap {
  'load:progress': LoadProgressPayload;
  'load:error': LoadErrorPayload;
  'load:done': LoadReport;
  'model:added': { model: SceneModel };
  'model:removed': { id: string };
  'model:updated': { id: string; model: SceneModel };
  'material:added': { material: SceneMaterial };
  'material:removed': { id: string };
  'material:updated': { id: string; material: SceneMaterial };
  'config:updated': { config: SceneGlobalConfig };
  'camera:changed': CameraSettings;
  'selection:changed': SelectionPayload;
  'transform:changed': TransformPayload;
  'render:stats': RenderStatsPayload;
}

export type SceneEventName = keyof SceneEventMap;