import type { Group, InstancedMesh, Matrix4 } from 'three';

declare module 'three/examples/jsm/generators/city/BenchGenerator.js' {
  export class BenchGenerator {
    constructor(parameters?: Record<string, unknown>);
    /** 生成单个实例化街边长椅网格（沿 X 延伸、座椅朝向 +Z、贴地 y=0）。 */
    build(placements: Matrix4[]): InstancedMesh;
    dispose(): void;
  }
}

declare module 'three/examples/jsm/generators/city/HydrantGenerator.js' {
  export class HydrantGenerator {
    constructor(parameters?: Record<string, unknown>);
    /** 生成单个实例化消防栓网格（泵口朝向 +Z、贴地 y=0）。 */
    build(placements: Matrix4[]): InstancedMesh;
    dispose(): void;
  }
}

declare module 'three/examples/jsm/generators/city/StreetlightGenerator.js' {
  export class StreetlightGenerator {
    constructor(parameters?: Record<string, unknown>);
    /** 生成单个实例化路灯网格（灯臂朝向 +Z、贴地 y=0）。 */
    build(placements: Matrix4[]): InstancedMesh;
    dispose(): void;
  }
}

declare module 'three/examples/jsm/generators/city/TrafficlightGenerator.js' {
  export class TrafficlightGenerator {
    constructor(parameters?: Record<string, unknown>);
    /** 生成单个实例化信号灯网格（横臂朝向 +Z、贴地 y=0）。 */
    build(placements: Matrix4[]): InstancedMesh;
    dispose(): void;
  }
}

declare module 'three/examples/jsm/generators/city/PersonGenerator.js' {
  export class PersonGenerator {
    constructor(parameters?: Record<string, unknown>);
    /** 生成行人实例组（包含行走 / 站立两个实例化网格，朝向 +Z、贴地 y=0）。 */
    build(placements: Matrix4[]): Group;
    dispose(): void;
  }
}

declare module 'three/examples/jsm/generators/city/TrashcanGenerator.js' {
  export class TrashcanGenerator {
    constructor(parameters?: Record<string, unknown>);
    /** 生成单个实例化垃圾桶网格（居中 X/Z、贴地 y=0）。 */
    build(placements: Matrix4[]): InstancedMesh;
    dispose(): void;
  }
}