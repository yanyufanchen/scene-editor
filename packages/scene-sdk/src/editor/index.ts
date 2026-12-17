import {
  createDefaultScene,
  type AssetSummary,
  type QualityLevel,
  type SceneJSON,
} from '@scene/shared';
import type { AssetResolverOptions } from '../core/assets';
import { SceneSDK } from '../SceneSDK';

export interface EditorOptions {
  container: HTMLElement;
  json?: SceneJSON;
  quality?: QualityLevel;
  assets?: AssetResolverOptions;
  assetIndex?: AssetSummary[];
  autoStart?: boolean;
}

export function createEditor(options: EditorOptions): SceneSDK {
  const sdk = new SceneSDK({
    container: options.container,
    mode: 'editor',
    quality: options.quality,
    assets: options.assets,
    assetIndex: options.assetIndex,
    autoStart: options.autoStart,
  });
  void sdk.loadScene(options.json ?? createDefaultScene('未命名场景'));
  console.log('[editor:diag] created');
  return sdk;
}

export { SceneSDK };
export { ViewerHelper } from '../components/viewerHelper';
export type {
  EnvironmentNodeId,
  PlotDrawKind,
  PlotDrawResult,
  PlotDrawSegment,
  SceneSDKOptions,
} from '../SceneSDK';
export type { AssetResolverOptions } from '../core/assets';
export {
  DRACO_DECODER_PATH,
  SUPPORTED_MODEL_EXTS,
  createGLTFLoader,
  loadModelObject,
} from '../core/modelLoader';
export { Effect, Label, Material, ParametricModel } from '../library';
export type {
  EffectOptions,
  LabelKind,
  LabelOptions,
  MaterialOptions,
  ParametricModelOptions,
  ParametricModelParam,
} from '../library';