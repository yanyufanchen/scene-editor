import type {
  EditorToolId,
  SceneGlobalConfig,
  SceneMaterial,
  SceneModel,
  TerrainState,
} from './scene';

export type ModelPatch = Partial<Omit<SceneModel, 'id'>>;
export type MaterialPatch = Partial<Omit<SceneMaterial, 'id'>>;

export interface EditorActionMap {
  'model.add': { model: SceneModel; material?: SceneMaterial };
  'model.remove': { model: SceneModel };
  'model.update': { id: string; before: ModelPatch; after: ModelPatch };
  'model.transform': { id: string; before: ModelPatch; after: ModelPatch };
  'material.add': { material: SceneMaterial };
  'material.remove': { material: SceneMaterial };
  'material.update': { id: string; before: MaterialPatch; after: MaterialPatch };
  'material.assign': { modelId: string; before: ModelPatch; after: ModelPatch };
  'config.update': { before: SceneGlobalConfig; after: SceneGlobalConfig };
  'tool.change': { before: EditorToolId; after: EditorToolId };
  'terrain.update': { before: TerrainState; after: TerrainState };
}

export type EditorActionType = keyof EditorActionMap;

export type EditorAction = {
  [K in EditorActionType]: { type: K; label: string } & EditorActionMap[K];
}[EditorActionType];

export type EditorActionOf<K extends EditorActionType> = Extract<EditorAction, { type: K }>;