/**
 * 参数模型组件注册表。
 *
 * 资源 config 的 `type` 在此映射到具体组件类；新增一种组件形态时
 * 只需新增组件类并在此登记，资源库扩充则只需新增 config。
 */
import type { ParametricComponentType } from '@scene/shared';
import { CommercialComplexComponent } from '../building/CommercialComplexComponent';
import { MixedUseOfficeComponent } from '../building/MixedUseOfficeComponent';
import { ModernResidentialComponent } from '../building/ModernResidentialComponent';
import { NeoClassicalResidentialComponent } from '../building/NeoClassicalResidentialComponent';
import { FenceComponent } from './FenceComponent';
import { FlowLineComponent } from './FlowLineComponent';
import { LabelComponent } from './LabelComponent';
import { ParametricComponent } from './ParametricComponent';
import { PipeComponent } from './PipeComponent';
import { GrassComponent } from '../vegetation/GrassComponent';
import { ShrubComponent } from '../vegetation/ShrubComponent';
import { TreeComponent } from '../vegetation/TreeComponent';
import { CarComponent } from '../furniture/CarComponent';
import { CounterComponent } from '../furniture/CounterComponent';
import { HydrantComponent } from '../furniture/HydrantComponent';
import { LoungeChairComponent } from '../furniture/LoungeChairComponent';
import { PersonComponent } from '../furniture/PersonComponent';
import { StreetlightComponent } from '../furniture/StreetlightComponent';
import { TrafficlightComponent } from '../furniture/TrafficlightComponent';
import { TrashcanComponent } from '../furniture/TrashcanComponent';

export { FenceComponent } from './FenceComponent';
export { FlowLineComponent } from './FlowLineComponent';
export { LabelComponent } from './LabelComponent';
export { PipeComponent } from './PipeComponent';
export { GrassComponent } from '../vegetation/GrassComponent';
export { ShrubComponent } from '../vegetation/ShrubComponent';
export { TreeComponent } from '../vegetation/TreeComponent';
export { CarComponent } from '../furniture/CarComponent';
export { CounterComponent } from '../furniture/CounterComponent';
export { HydrantComponent } from '../furniture/HydrantComponent';
export { LoungeChairComponent } from '../furniture/LoungeChairComponent';
export { PersonComponent } from '../furniture/PersonComponent';
export { StreetlightComponent } from '../furniture/StreetlightComponent';
export { TrafficlightComponent } from '../furniture/TrafficlightComponent';
export { TrashcanComponent } from '../furniture/TrashcanComponent';
export {
  createPlotMaterial,
  ParametricComponent,
} from './ParametricComponent';
export type {
  ParametricBuildContext,
  ParametricMaterialOptions,
} from './ParametricComponent';

/** 组件工厂：每次构建创建新实例，避免组件间共享状态。 */
export type ParametricComponentFactory = () => ParametricComponent;

export const PARAMETRIC_COMPONENTS: Record<ParametricComponentType, ParametricComponentFactory> = {
  Residential: () => new ModernResidentialComponent(),
  NeoClassicalResidential: () => new NeoClassicalResidentialComponent(),
  CommercialComplex: () => new CommercialComplexComponent(),
  MixedUseOffice: () => new MixedUseOfficeComponent(),
  Fence: () => new FenceComponent(),
  Pipe: () => new PipeComponent(),
  FlowLine: () => new FlowLineComponent(),
  VegetationTree: () => new TreeComponent(),
  VegetationShrub: () => new ShrubComponent(),
  VegetationGrass: () => new GrassComponent(),
  LoungeChair: () => new LoungeChairComponent(),
  Counter: () => new CounterComponent(),
  Car: () => new CarComponent(),
  Hydrant: () => new HydrantComponent(),
  Streetlight: () => new StreetlightComponent(),
  Trafficlight: () => new TrafficlightComponent(),
  Person: () => new PersonComponent(),
  Trashcan: () => new TrashcanComponent(),
  LabelIcon: () => new LabelComponent('LabelIcon'),
  LabelText: () => new LabelComponent('LabelText'),
  // 道路与人行道已下线：几何统一由路网剖面扫掠器生成（见 roadPlotBuilder）
  Road: () => unsupportedRoadComponent('Road'),
  Sidewalk: () => unsupportedRoadComponent('Sidewalk'),
};

/**
 * 道路 / 人行道已移除独立组件：这两类资源改由 `buildRoadPlotObject`
 * 按 config 剖面统一生成，误走组件工厂时立即报错暴露调用点。
 */
function unsupportedRoadComponent(type: ParametricComponentType): never {
  throw new Error(`道路资源不再使用参数组件：${type}（请走 roadPlotBuilder）`);
}

/** 依据组件类型创建组件实例。 */
export function createParametricComponent(type: ParametricComponentType): ParametricComponent {
  const factory = PARAMETRIC_COMPONENTS[type];
  if (!factory) throw new Error(`未登记的参数模型组件类型：${type}`);
  return factory();
}