/**
 * 风格化草地生成器（参考 threejs-grass 思路）。
 *
 * 过去的草坪是「薄箱体贴图 + 交叉草簇面片」，近看像一片绿色地毯。
 * 这里改为实例化草叶：用一张 BufferGeometry 描述单片草叶（自根部向梢部收窄、
 * 微向前弓、根黄梢绿），再通过 InstancedMesh 一次性布下成千上万片草叶，
 * 每片草叶独立随机朝向 / 俯仰 / 高低，形成真实草地的轮廓与层次。
 *
 * 真实感的另一半来自「风」：草叶材质通过 positionNode 在顶点阶段注入
 * 逐顶点的风动位移，位移幅度随草叶高度（离地越高的梢部摆动越大）与实例位置
 * （让风以波的形式掠过整片草地）变化。动画由 `animateGrass` 逐帧推进时间。
 *
 * 与 ez-tree 的乔木 / 灌木一致，本模块走「外部生成器直接产出对象」路径，
 * 直接返回一个含「垫层 + 草叶实例」的 Group，供草坪组件与建筑组件复用。
 */
import * as THREE from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { Fn, cos, positionGeometry, positionLocal, sin, uniform, vec3 } from 'three/tsl';
import { createLawnMaterial, mulberry32 } from '../utils/foliage';

export interface GrassFieldOptions {
  /** 草地中心 X（米）。 */
  x: number;
  /** 草地中心 Z（米）。 */
  z: number;
  /** 草地宽度（米）。 */
  width: number;
  /** 草地深度（米）。 */
  depth: number;
  /** 草面基准高度（草根与垫层顶面所在水平面，米）。 */
  y: number;
  seed?: number;
  /** 草叶高度（米）。 */
  height?: number;
  /** 每平米草叶数量。 */
  density?: number;
  /** 草叶宽度（米）。 */
  bladeWidth?: number;
  /** 草坪垫层厚度（米），向下填充以遮住下方基座 / 屋面板。 */
  bedThickness?: number;
  /** 整体色调（十六进制），用于统一草坪与建筑 / 资源风格。 */
  tint?: string;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

/** 草叶三段渐变色：根部偏暗黄绿、中部鲜绿、梢部浅绿偏黄。 */
const BLADE_ROOT = new THREE.Color('#4a6b2f');
const BLADE_MID = new THREE.Color('#6f9e3f');
const BLADE_TIP = new THREE.Color('#a4c968');


/** 计算草叶在高度 t（0 根部 ~ 1 梢部）处的颜色。 */
function bladeColorAt(t: number, target: THREE.Color): THREE.Color {
  if (t < 0.5) {
    return target.copy(BLADE_ROOT).lerp(BLADE_MID, t * 2);
  }
  return target.copy(BLADE_MID).lerp(BLADE_TIP, (t - 0.5) * 2);
}

/** 单片草叶几何体（模块级缓存，所有草地共享同一片草叶形状）。 */
let bladeGeometryCache: THREE.BufferGeometry | null = null;

function createBladeGeometry(): THREE.BufferGeometry {
  if (bladeGeometryCache) {
    return bladeGeometryCache;
  }
  // 草叶以 (0,0,0) 为根、朝 +Y 生长到 1，宽度随高度收窄，整体微向前 (+Z) 弓。
  const segments = 5;
  const halfRoot = 0.5;
  const halfTip = 0.06;
  const bend = 0.24;
  const positions: number[] = [];
  const colors: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const color = new THREE.Color();

  for (let i = 0; i <= segments; i += 1) {
    const t = i / segments;
    const y = t;
    const halfW = THREE.MathUtils.lerp(halfRoot, halfTip, t);
    const z = bend * t * t;
    bladeColorAt(t, color);
    for (const side of [-1, 1] as const) {
      positions.push(side * halfW, y, z);
      colors.push(color.r, color.g, color.b);
      normals.push(0, 0, 1);
      uvs.push(side > 0 ? 1 : 0, t);
    }
  }
  for (let i = 0; i < segments; i += 1) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, c, b, b, c, d);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  bladeGeometryCache = geometry;
  return geometry;
}

/** 创建带风动注入的草叶材质（每片草地独立，以支持各自的色调与独立动画）。 */
function createBladeMaterial(tint: string | undefined): MeshStandardNodeMaterial {
  const uGrassTime = uniform(0);
  const uGrassWind = uniform(0.5);

  const material = new MeshStandardNodeMaterial({
    color: tint ? new THREE.Color(tint) : new THREE.Color('#ffffff'),
    roughness: 0.86,
    metalness: 0,
    vertexColors: true,
    side: THREE.DoubleSide,
  });

  material.positionNode = Fn(() => {
    const grassWx = positionLocal.x;
    const grassWz = positionLocal.z;
    const waveA = sin(uGrassTime.mul(1.5).add(grassWx.mul(1.4)).add(grassWz.mul(1.7)));
    const waveB = sin(uGrassTime.mul(2.6).add(grassWx.mul(2.1)).sub(grassWz.mul(0.9)));
    const sway = uGrassWind.mul(positionGeometry.y).mul(positionGeometry.y);
    const offsetX = waveA.add(waveB).mul(0.5).mul(sway).mul(0.16);
    const offsetZ = cos(uGrassTime.mul(1.3).add(grassWx.mul(0.8)).add(grassWz.mul(1.5))).mul(sway).mul(0.1);
    return positionLocal.add(vec3(offsetX, 0.0, offsetZ));
  })();

  material.userData.__owned = true;
  material.userData.__grassWind = { uTime: uGrassTime };
  return material;
}

/** 在草地上逐片布点草叶实例，返回 InstancedMesh。 */
function createBladeMesh(
  count: number,
  options: Required<
    Pick<
      GrassFieldOptions,
      'width' | 'depth' | 'height' | 'bladeWidth' | 'castShadow' | 'receiveShadow'
    >
  > &
    Pick<GrassFieldOptions, 'tint'>,
  rand: () => number,
): THREE.InstancedMesh {
  const { width, depth, height, bladeWidth, tint } = options;
  const geometry = createBladeGeometry();
  const material = createBladeMaterial(tint);
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.name = 'grass-blades';
  mesh.castShadow = options.castShadow;
  mesh.receiveShadow = options.receiveShadow;
  // 实例分布范围远大于单片草叶几何，关闭视锥剔除避免整片草地在原点移出视野时消失。
  mesh.frustumCulled = false;

  // 布局：约 1/3 草叶聚成草簇（更接近真实草坪的丛生感），其余均匀散布。
  const margin = Math.min(0.35, Math.min(width, depth) * 0.22);
  const halfW = Math.max(0.1, width / 2 - margin);
  const halfD = Math.max(0.1, depth / 2 - margin);
  const clumpCount = Math.max(1, Math.round(count / 120));
  const clumps: { x: number; z: number; r: number }[] = [];
  for (let c = 0; c < clumpCount; c += 1) {
    clumps.push({
      x: (rand() - 0.5) * halfW * 2,
      z: (rand() - 0.5) * halfD * 2,
      r: 0.16 + rand() * 0.34,
    });
  }

  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const euler = new THREE.Euler();
  const leanAxis = new THREE.Vector3(1, 0, 0);
  const leanQuat = new THREE.Quaternion();
  const instanceColors = new Float32Array(count * 3);

  const clamp = (value: number, min: number, max: number): number =>
    Math.min(max, Math.max(min, value));

  for (let i = 0; i < count; i += 1) {
    const isClump = rand() < 0.35;
    let px: number;
    let pz: number;
    if (isClump) {
      const clump = clumps[(rand() * clumpCount) | 0];
      px = clump.x + (rand() - 0.5) * clump.r * 2;
      pz = clump.z + (rand() - 0.5) * clump.r * 2;
    } else {
      px = (rand() - 0.5) * halfW * 2;
      pz = (rand() - 0.5) * halfD * 2;
    }
    px = clamp(px, -halfW, halfW);
    pz = clamp(pz, -halfD, halfD);

    const h = height * (0.7 + rand() * 0.6);
    const w = bladeWidth * (0.8 + rand() * 0.4);
    position.set(px, 0, pz);

    // 朝向随机，再绕局部 X 轴随机俯仰，形成向外自然倒伏。
    euler.set(0, rand() * Math.PI * 2, 0);
    quaternion.setFromEuler(euler);
    leanQuat.setFromAxisAngle(leanAxis, (rand() - 0.5) * 0.7);
    quaternion.multiply(leanQuat);

    scale.set(w, h, h);
    matrix.compose(position, quaternion, scale);
    mesh.setMatrixAt(i, matrix);

    const brightness = 0.8 + rand() * 0.42;
    instanceColors[i * 3] = brightness;
    instanceColors[i * 3 + 1] = brightness;
    instanceColors[i * 3 + 2] = brightness * (0.92 + rand() * 0.08);
  }

  mesh.instanceMatrix.needsUpdate = true;
  const colorAttr = new THREE.InstancedBufferAttribute(instanceColors, 3);
  colorAttr.setUsage(THREE.StaticDrawUsage);
  mesh.instanceColor = colorAttr;

  return mesh;
}

/** 构建一整片草地：垫层 + 草叶实例。 */
export function buildGrassField(options: GrassFieldOptions): THREE.Group {
  const width = Math.max(0.5, options.width);
  const depth = Math.max(0.5, options.depth);
  const height = Math.max(0.05, options.height ?? 0.34);
  const density = Math.max(1, options.density ?? 220);
  const bladeWidth = Math.max(0.01, options.bladeWidth ?? 0.06);
  const bedThickness = Math.max(0.02, options.bedThickness ?? 0.08);
  const rand = mulberry32(options.seed ?? 1);

  const group = new THREE.Group();
  group.name = 'grass-field';
  // 草面基准面设为 group 原点，垫层向下填充、草叶从原点向上生长。
  group.position.set(options.x, options.y, options.z);

  // 1) 草坪垫层：给草地一个实心底色，密草下方不露基座。
  const bedGeometry = new THREE.BoxGeometry(width, bedThickness, depth);
  bedGeometry.translate(0, -bedThickness / 2, 0);
  const bedMaterial = createLawnMaterial({
    tint: options.tint,
    roughness: 0.9,
    metalness: 0,
  });
  const bed = new THREE.Mesh(bedGeometry, bedMaterial);
  bed.name = 'grass-bed';
  bed.castShadow = false;
  bed.receiveShadow = options.receiveShadow ?? true;
  group.add(bed);

  // 2) 草叶实例。
  const bladeCount = Math.min(200000, Math.max(1, Math.round(width * depth * density)));
  const blades = createBladeMesh(
    bladeCount,
    {
      width,
      depth,
      height,
      bladeWidth,
      tint: options.tint,
      castShadow: options.castShadow ?? false,
      receiveShadow: options.receiveShadow ?? true,
    },
    rand,
  );
  group.add(blades);

  return group;
}

/** 推进所有草地的风动时间。 */
export function animateGrass(root: THREE.Object3D, delta: number): void {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      const wind = (material as THREE.MeshStandardMaterial).userData?.__grassWind;
      if (wind) {
        wind.uTime.value += delta;
      }
    }
  });
}