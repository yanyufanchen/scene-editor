/**
 * 建筑组件出口：基类、共用几何工具与具体风格实现。
 */
export { BuildingComponent } from './BuildingComponent';
export type {
  BuildingComponentType,
  BuildingParams,
  FacadePatchInput,
} from './BuildingComponent';
export {
  assembleBuilding,
  createBuildingBuckets,
  pushBox,
  pushFacade,
  pushMassShell,
} from './buildingKit';
export type {
  BuildingBucketKey,
  BuildingBuckets,
  BuildingMaterials,
  FacadePatch,
  MassShell,
  Vec3,
} from './buildingKit';
export { ModernResidentialComponent } from './ModernResidentialComponent';
export { NeoClassicalResidentialComponent } from './NeoClassicalResidentialComponent';
export { CommercialComplexComponent } from './CommercialComplexComponent';
export { MixedUseOfficeComponent } from './MixedUseOfficeComponent';