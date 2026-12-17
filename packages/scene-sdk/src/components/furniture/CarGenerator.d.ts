import type { Group, Matrix4 } from 'three';

declare module 'three/examples/jsm/generators/city/CarGenerator.js' {
  /** CarGenerator.build() 的单车放置描述。 */
  export interface CarPlacement {
    matrix: Matrix4;
    color: number | string;
  }

  export class CarGenerator {
    static readonly taxiColor: number;
    constructor(parameters?: Record<string, unknown>);
    /** 按车型分桶生成实例化汽车网格组（车身沿 +Z，轮胎贴地 y=0）。 */
    build(cars: CarPlacement[]): Group;
    dispose(): void;
  }
}