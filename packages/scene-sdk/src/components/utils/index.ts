/**
 * 工具类组件出口：标绘几何构建、流动驱动与程序贴图生成。
 */
export {
  FACADE_BAYS_PER_TILE,
  facadeTextureSet,
} from './facadeTextures';
export type {
  FacadePattern,
  FacadeTextureOptions,
  FacadeTextureSet,
} from './facadeTextures';
export {
  animateFlowTextures,
  buildFenceGeometry,
  buildFlowLineGeometry,
  buildPipeGeometry,
  markFlow,
  sampleCatmullRom,
} from './plotting';
export type { PlotFlowDescriptor } from './plotting';
export {
  createFenceTexture,
  createFenceStripeTexture,
  createFlowTexture,
  createNodeTexture,
  createPipeTexture,
  loadExternalTexture,
  NODE_TEXTURE_FACTORIES,
} from './plotTextures';
export type { NodeTextureKind, PlotTextureOptions } from './plotTextures';