import type {
  EditorAction,
  MaterialPatch,
  ModelPatch,
} from './types/op';
import type { SceneJSON, SceneModel } from './types/scene';

function patchModel(model: SceneModel, patch: ModelPatch): SceneModel {
  return {
    ...model,
    ...patch,
    transform: patch.transform ? { ...patch.transform } : model.transform,
    params: patch.params ? { ...patch.params } : model.params,
  };
}

function upsertById<T extends { id: string }>(list: T[], item: T): T[] {
  const index = list.findIndex((entry) => entry.id === item.id);
  if (index === -1) return [...list, item];
  const next = list.slice();
  next[index] = item;
  return next;
}

function applyModelPatch(
  json: SceneJSON,
  id: string,
  patch: ModelPatch,
): SceneJSON {
  const model = json.models.find((item) => item.id === id);
  if (!model) return json;
  return {
    ...json,
    models: upsertById(json.models, patchModel(model, patch)),
  };
}

function applyMaterialPatch(
  json: SceneJSON,
  id: string,
  patch: MaterialPatch,
): SceneJSON {
  const material = json.materials.find((item) => item.id === id);
  if (!material) return json;
  return {
    ...json,
    materials: upsertById(json.materials, { ...material, ...patch }),
  };
}

export function applyEditorAction(json: SceneJSON, action: EditorAction): SceneJSON {
  switch (action.type) {
    case 'model.add': {
      const models = upsertById(json.models, action.model);
      const materials = action.material
        ? upsertById(json.materials, action.material)
        : json.materials;
      return { ...json, models, materials };
    }
    case 'model.remove':
      return {
        ...json,
        models: json.models.filter((model) => model.id !== action.model.id),
      };
    case 'model.update':
    case 'model.transform':
      return applyModelPatch(json, action.id, action.after);
    case 'material.assign':
      return applyModelPatch(json, action.modelId, action.after);
    case 'material.add':
      return {
        ...json,
        materials: upsertById(json.materials, action.material),
      };
    case 'material.remove':
      return {
        ...json,
        materials: json.materials.filter((item) => item.id !== action.material.id),
      };
    case 'material.update':
      return applyMaterialPatch(json, action.id, action.after);
    case 'config.update':
      return { ...json, globalConfig: action.after };
    case 'terrain.update':
      return { ...json, terrain: action.after };
    case 'tool.change':
      return json;
  }
}

export function invertEditorAction(action: EditorAction): EditorAction {
  switch (action.type) {
    case 'model.add':
      return { ...action, type: 'model.remove', model: action.model };
    case 'model.remove':
      return { ...action, type: 'model.add', model: action.model };
    case 'model.update':
      return { ...action, before: action.after, after: action.before };
    case 'model.transform':
      return { ...action, before: action.after, after: action.before };
    case 'material.assign':
      return { ...action, before: action.after, after: action.before };
    case 'material.add':
      return { ...action, type: 'material.remove', material: action.material };
    case 'material.remove':
      return { ...action, type: 'material.add', material: action.material };
    case 'material.update':
      return { ...action, before: action.after, after: action.before };
    case 'config.update':
      return { ...action, before: action.after, after: action.before };
    case 'terrain.update':
      return { ...action, before: action.after, after: action.before };
    case 'tool.change':
      return { ...action, before: action.after, after: action.before };
  }
}

export function deepCloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}