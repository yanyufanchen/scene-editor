/**
 * 程序化树木：递归分形生长枝干 + 枝梢实例化叶片。
 *
 * 实现要点：
 *   1. 递归生长：主干由粗到细逐级衰减，每级按 branchCount 分叉，
 *      子枝长度 / 粗细 / 偏转角都带可控随机扰动（同种子结果稳定可复现）；
 *   2. 枝干几何：每段用圆柱（CylinderGeometry）表达，收分半径随级数衰减，
 *      段与段共用同一套 position / normal / uv + 索引属性，可直接参与
 *      mergeGeometries 分桶合并，不额外增加 draw call；
 *   3. 叶片几何：片状四边形面片，由外部按材质创建 InstancedMesh 批量实例化，
 *      一棵树只输出一份实例变换数据，多棵树可汇总到同一个 InstancedMesh。
 *
 * 坐标约定：树根位于 (x, y, z)，Y 轴向上，所有几何直接生成在世界坐标，
 * 因此调用方无需再对结果做矩阵变换。
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const UP = new THREE.Vector3(0, 1, 0);

/** 固定种子随机数：保证同参数下树的形态完全一致。 */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 树木生成参数，全部可调。 */
export interface ProceduralTreeParams {
  /** 树根位置。 */
  x?: number;
  y?: number;
  z?: number;
  /** 主干高度（米）。 */
  trunkHeight?: number;
  /** 主干基部半径（米）。 */
  trunkRadius?: number;
  /** 每个分叉点的子枝数量。 */
  branchCount?: number;
  /** 递归深度：0 表示只有主干。 */
  depth?: number;
  /** 枝桠相对父枝的弯曲角度（弧度）。 */
  bendAngle?: number;
  /** 弯曲角度的随机扰动幅度（0~1，越大越不规则）。 */
  bendJitter?: number;
  /** 枝干长度逐级衰减系数。 */
  lengthDecay?: number;
  /** 枝干粗细逐级衰减系数。 */
  radiusDecay?: number;
  /** 叶片尺寸（米）。 */
  leafSize?: number;
  /** 每段末级枝上散布的叶片数量。 */
  leafDensity?: number;
  /** 随机种子。 */
  seed?: number;
  /** 主干整体倾斜（弧度）。 */
  lean?: number;
  /** 圆柱径向分段数，越小越省面。 */
  radialSegments?: number;
}

/** 单片叶的实例变换数据。 */
export interface LeafInstance {
  position: THREE.Vector3;
  rotation: THREE.Euler;
  scale: number;
}

/** 一棵树的生成结果：枝干几何 + 叶片实例数据。 */
export interface ProceduralTreeResult {
  /** 合并后的枝干几何；depth 为 0 且无分段时为 null。 */
  branch: THREE.BufferGeometry | null;
  /** 叶片实例列表，交给 InstancedMesh 批量绘制。 */
  leaves: LeafInstance[];
}

const DEFAULTS: Required<ProceduralTreeParams> = {
  x: 0,
  y: 0,
  z: 0,
  trunkHeight: 3.4,
  trunkRadius: 0.2,
  branchCount: 3,
  depth: 3,
  bendAngle: 0.52,
  bendJitter: 0.45,
  lengthDecay: 0.72,
  radiusDecay: 0.66,
  leafSize: 0.32,
  leafDensity: 26,
  seed: 1,
  lean: 0,
  radialSegments: 6,
};

/**
 * 叶片卡片几何：两片竖向四边形面片交叉成「十」字。
 *
 * 单片面片从侧面看会变成一条线，树冠一转动就露出大片空洞；
 * 十字交叉让每个实例从任意角度都有叶片剪影，等效叶面积翻倍，
 * 同样的实例数量下树冠明显更茂密。
 */
export function createLeafCardGeometry(): THREE.BufferGeometry {
  const front = new THREE.PlaneGeometry(0.62, 1);
  const side = new THREE.PlaneGeometry(0.62, 1);
  side.rotateY(Math.PI / 2);
  const merged = mergeGeometries([front, side], false);
  front.dispose();
  side.dispose();
  return merged ?? new THREE.PlaneGeometry(0.62, 1);
}

/**
 * 把叶片实例数据组装成一个 InstancedMesh。
 *
 * 多棵树可以先把 leaves 汇总到同一数组再调用本函数，
 * 于是整片树林只需一个 InstancedMesh / 一次 draw call。
 */
export function createLeafInstances(
  leaves: LeafInstance[],
  material: THREE.Material,
  name = 'tree-leaves',
): THREE.InstancedMesh | null {
  if (leaves.length === 0) {
    return null;
  }
  const geometry = createLeafCardGeometry();
  const mesh = new THREE.InstancedMesh(geometry, material, leaves.length);
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  for (let i = 0; i < leaves.length; i += 1) {
    const leaf = leaves[i];
    quaternion.setFromEuler(leaf.rotation);
    scale.setScalar(leaf.scale);
    matrix.compose(leaf.position, quaternion, scale);
    mesh.setMatrixAt(i, matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.name = name;
  // 叶片为 alpha 裁切面片，投影会形成整片方块阴影，故只接收阴影。
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * 程序化树木生成器。
 *
 * 同一个类实例可反复调用 generate() 得到同一形态；
 * 传入不同 seed / 尺寸即可生成多棵形态各异的树。
 */
export class ProceduralTree {
  readonly params: Required<ProceduralTreeParams>;

  constructor(params: ProceduralTreeParams = {}) {
    this.params = { ...DEFAULTS, ...params };
  }

  /** 生成枝干几何与叶片实例数据。 */
  generate(): ProceduralTreeResult {
    const p = this.params;
    const rnd = mulberry32(p.seed * 7919 + 17);
    const segments: THREE.BufferGeometry[] = [];
    const leaves: LeafInstance[] = [];

    const origin = new THREE.Vector3(p.x, p.y, p.z);
    // 主干初始方向：绕 Z 轴倾斜 lean，形成自然斜生姿态。
    const direction = new THREE.Vector3(Math.sin(p.lean), Math.cos(p.lean), 0).normalize();

    this.grow(origin, direction, p.trunkHeight, p.trunkRadius, 0, rnd, segments, leaves);

    const branch = segments.length > 0 ? mergeGeometries(segments, false) : null;
    segments.forEach((geometry) => geometry.dispose());
    if (branch) {
      branch.computeBoundingSphere();
    }
    return { branch, leaves };
  }

  /**
   * 递归生长一段枝干。
   *
   * @param origin 枝段起点
   * @param direction 生长方向（单位向量）
   * @param length 枝段长度
   * @param radius 枝段基部半径
   * @param level 当前递归层级（0 为主干）
   */
  private grow(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    length: number,
    radius: number,
    level: number,
    rnd: () => number,
    segments: THREE.BufferGeometry[],
    leaves: LeafInstance[],
  ): void {
    const p = this.params;
    const end = origin.clone().addScaledVector(direction, length);
    const topRadius = Math.max(0.012, radius * p.radiusDecay);

    // 枝干用开口圆柱表达：两端被父枝 / 子枝或叶片遮挡，省去端面三角形。
    const geometry = new THREE.CylinderGeometry(
      topRadius,
      radius,
      length,
      p.radialSegments,
      1,
      true,
    );
    geometry.translate(0, length / 2, 0);
    geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, direction));
    geometry.translate(origin.x, origin.y, origin.z);
    segments.push(geometry);

    // 到达最大递归深度：沿本段枝梢散布叶片，结束生长。
    if (level >= p.depth) {
      this.pushLeaves(origin, direction, length, rnd, leaves);
      return;
    }

    const childCount = Math.max(2, Math.round(p.branchCount));
    for (let i = 0; i < childCount; i += 1) {
      // 子枝绕父枝均匀分布，方位角再加随机扰动，避免出现规则伞骨。
      const azimuth = (i / childCount) * Math.PI * 2 + rnd() * 0.55;
      const bend = p.bendAngle * (0.75 + rnd() * p.bendJitter);

      // 取一条与父枝垂直的轴，绕它把父枝方向掰弯 bend 弧度。
      const axis = new THREE.Vector3().crossVectors(direction, UP);
      if (axis.lengthSq() < 1e-6) {
        axis.set(1, 0, 0);
      }
      axis.normalize().applyAxisAngle(direction, azimuth);

      const childDir = direction.clone().applyAxisAngle(axis, bend);
      // 轻微向上偏置：让树冠向上收拢，而不是被重力拉成下垂扫帚。
      childDir.y += 0.18;
      childDir.normalize();

      const childLength = length * p.lengthDecay * (0.85 + rnd() * 0.3);
      const childRadius = Math.max(0.015, radius * p.radiusDecay * (0.9 + rnd() * 0.2));
      this.grow(end, childDir, childLength, childRadius, level + 1, rnd, segments, leaves);
    }
  }

  /**
   * 枝梢叶片：沿末级枝段散布叶团，朝向随机。
   *
   * 只在梢点堆叶片会让树冠变成一串「绒球」，沿整段末级枝散布
   * 才能把叶团铺满树冠体积；叶片在球内采样而不是贴在一个平面上，
   * 树冠从任何角度看都是实心的，不会透出枝干骨架。
   */
  private pushLeaves(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    length: number,
    rnd: () => number,
    leaves: LeafInstance[],
  ): void {
    const p = this.params;
    const count = Math.max(1, Math.round(p.leafDensity));
    const spread = p.leafSize * 1.55;
    const base = new THREE.Vector3();
    const offset = new THREE.Vector3();
    for (let i = 0; i < count; i += 1) {
      // 沿枝段取样：靠后段更密，让叶片聚在梢部。
      const t = 0.2 + rnd() * 0.8;
      base.copy(origin).addScaledVector(direction, length * t);
      // 球内均匀采样（cbrt 保证体积均匀），让叶团有厚度而不是薄片。
      const azimuth = rnd() * Math.PI * 2;
      const polar = Math.acos(1 - 2 * rnd());
      const radius = spread * Math.cbrt(rnd());
      offset.set(
        Math.sin(polar) * Math.cos(azimuth),
        Math.cos(polar),
        Math.sin(polar) * Math.sin(azimuth),
      );
      base.addScaledVector(offset, radius);
      leaves.push({
        position: base.clone(),
        rotation: new THREE.Euler(
          (rnd() - 0.5) * 1.6,
          rnd() * Math.PI * 2,
          (rnd() - 0.5) * 1.6,
        ),
        scale: p.leafSize * (0.75 + rnd() * 0.5),
      });
    }
  }
}