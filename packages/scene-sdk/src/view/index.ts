import {
  createDefaultScene,
  type AssetSummary,
  type QualityLevel,
  type SceneJSON,
} from '@scene/shared';
import type { AssetResolverOptions } from '../core/assets';
import { SceneSDK, type SceneSDKMode } from '../SceneSDK';

export interface ViewerOptions {
  container: HTMLElement;
  json?: SceneJSON;
  quality?: QualityLevel;
  assets?: AssetResolverOptions;
  assetIndex?: AssetSummary[];
  autoStart?: boolean;
}

export interface LoadSceneOptions extends ViewerOptions {
  type?: SceneSDKMode;
}

export function createViewer(options: ViewerOptions): SceneSDK {
  const sdk = new SceneSDK({
    container: options.container,
    mode: 'preview',
    quality: options.quality,
    assets: options.assets,
    assetIndex: options.assetIndex,
    autoStart: options.autoStart,
  });
  void sdk.loadScene(
    options.json ?? createDefaultScene('预览场景', { withDemoContent: false }),
  );
  return sdk;
}

export async function loadScene(options: LoadSceneOptions): Promise<SceneSDK> {
  const sdk = new SceneSDK({
    container: options.container,
    mode: options.type ?? 'preview',
    quality: options.quality,
    assets: options.assets,
    assetIndex: options.assetIndex,
    autoStart: options.autoStart,
  });
  await sdk.loadScene(
    options.json ?? createDefaultScene('预览场景', { withDemoContent: false }),
  );
  return sdk;
}

export { SceneSDK };
export type { SceneSDKMode };
export type { SceneSDKOptions } from '../SceneSDK';
export type { AssetResolverOptions } from '../core/assets';
export {
  DRACO_DECODER_PATH,
  SUPPORTED_MODEL_EXTS,
  createGLTFLoader,
  loadModelObject,
} from '../core/modelLoader';
export {
  Effect,
  LABEL_ICON_PRESETS,
  LABEL_POINTER_HALF_WIDTH,
  LABEL_POINTER_HEIGHT,
  Label,
  Material,
  ParametricModel,
  resolveLabelIcon,
} from '../library';
export { BUILTIN_RESOURCE_CATALOG, ResourceCatalog } from '../library';
export type {
  EffectOptions,
  LabelKind,
  LabelOptions,
  MaterialOptions,
  ParametricModelOptions,
  ParametricModelParam,
  ResourceBuildOptions,
} from '../library';
export {
  animateFlowTextures,
  buildFenceGeometry,
  buildFlowLineGeometry,
  buildPipeGeometry,
  createFenceTexture,
  createFenceStripeTexture,
  createFlowTexture,
  createPipeTexture,
  FACADE_BAYS_PER_TILE,
  facadeTextureSet,
  loadExternalTexture,
  sampleCatmullRom,
} from '../components/utils';
export type {
  FacadePattern,
  FacadeTextureOptions,
  FacadeTextureSet,
  PlotTextureOptions,
} from '../components/utils';
export {
  BuildingComponent,
  CommercialComplexComponent,
  MixedUseOfficeComponent,
  ModernResidentialComponent,
} from '../components/building';
export type { BuildingParams, FacadePatchInput } from '../components/building';
export {
  createParametricComponent,
  FenceComponent,
  FlowLineComponent,
  LabelComponent,
  PARAMETRIC_COMPONENTS,
  PipeComponent,
} from '../components/parametric';
export type {
  ParametricBuildContext,
  ParametricMaterialOptions,
} from '../components/parametric';