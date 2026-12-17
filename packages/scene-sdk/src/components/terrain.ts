import * as THREE from 'three';
import { TerrainGenerator } from 'three/examples/jsm/generators/TerrainGenerator.js';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  Fn,
  If,
  cameraPosition,
  color,
  float,
  mix,
  mx_noise_float,
  normalView,
  normalWorld,
  positionView,
  positionWorld,
  smoothstep,
} from 'three/tsl';
import type { TerrainState, TerrainStroke } from '@scene/shared';

const CURSOR_SEGMENTS = 80;
const MIN_SEGMENTS = 32;
const MAX_SEGMENTS = 384;
/** 高度归一化区间的最小跨度，避免全平地时着色分带除零。 */
const MIN_HEIGHT_SPAN = 1;
const CURSOR_OFFSET = 0.15;
/** 边缘山体额外抬升量相对高度落差的比例，保证四周始终隆起而不是下陷成沟。 */
const RIM_LIFT_GAIN = 0.25;

type StrokeBounds = [number, number, number, number];

function clampSegments(value: number): number {
  return Math.max(MIN_SEGMENTS, Math.min(MAX_SEGMENTS, Math.round(value)));
}

function bakeKeyOf(state: TerrainState): string {
  return [
    state.seed,
    state.size,
    state.heightScale,
    state.erosion,
    state.plainRatio,
    clampSegments(state.segments),
  ].join('|');
}

/**
 * 按世界空间高度场扰动法线（Mikkelsen 表面梯度法），返回视图空间法线。
 *
 * 内置 bumpMap 依赖 UV 偏移采样，对世界坐标驱动的高度场无效，因此这里直接用
 * 高度的屏幕空间导数构造梯度。
 */
function bumpNormal(height: Node<'float'>, strength: Node<'float'>): Node<'vec3'> {
  const dpdx = positionView.dFdx();
  const dpdy = positionView.dFdy();
  const r1 = dpdy.cross(normalView);
  const r2 = normalView.cross(dpdx);
  const det = dpdx.dot(r1);
  const grad = det.sign().mul(height.dFdx().mul(r1).add(height.dFdy().mul(r2)));

  return det.abs().mul(normalView).sub(grad.mul(strength)).normalize();
}

/**
 * 地形材质（基于高度与坡度的分带着色，纯 TSL，无贴图）。
 *
 * 移植自 TerrainGenerator 的内置材质，但去掉了其中硬编码的「大气透视」：
 * 原实现在 180~820 米范围内自动去饱和并混入灰棕色，与场景雾无关，
 * 导致关闭雾效后远景依旧灰蒙蒙。远景的雾霾统一交给场景雾 / 后处理雾处理。
 */
function createTerrainMaterial(
  minHeight: Node<'float'>,
  maxHeight: Node<'float'>,
): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial();
  material.metalness = 0;

  const distance = positionWorld.distance(cameraPosition);

  // 两个驱动量：归一化高度（谷底 0 → 峰顶 1）与地表平坦度
  const altitude = positionWorld.y.sub(minHeight).div(maxHeight.sub(minHeight)).clamp();
  const flatness = normalWorld.y.clamp();
  const steep = flatness.oneMinus();

  // 三个复用的噪声尺度：分带边缘抖动、颗粒（约 5 米斑块）与大尺度漂移
  const detail = mx_noise_float(positionWorld.xz.mul(0.05));
  const grain = mx_noise_float(positionWorld.xz.mul(0.18));
  const macro = mx_noise_float(positionWorld.xz.mul(0.012));

  const grass = color(0x6e7253);
  const dryGrass = color(0x8a8550);
  const forest = color(0x39402f);
  const rock = color(0x716e68);
  const scree = color(0x837a6f);
  const lichen = color(0x6c7355);
  const snow = color(0xe9ecf0);
  const snowDeep = color(0xccd6e2);

  const bandA = positionWorld.y
    .mul(0.5)
    .add(positionWorld.x.mul(0.08))
    .add(positionWorld.z.mul(0.05))
    .add(detail.mul(3))
    .add(macro.mul(4))
    .sin();
  const bandB = positionWorld.y.mul(1.4).add(grain.mul(2)).sin();
  const strata = bandA.mul(0.6).add(bandB.mul(0.4)).mul(0.5).add(0.5);

  const lichenMask = smoothstep(0.45, 0.72, grain)
    .mul(smoothstep(0.62, 0.32, steep))
    .mul(smoothstep(0.66, 0.34, altitude));
  const rockShade = mix(rock, lichen, lichenMask.mul(0.45))
    .mul(strata.mul(0.36).add(0.8))
    .mul(grain.mul(0.18).add(1));

  let surface = mix(
    grass,
    dryGrass,
    smoothstep(0.15, 0.75, macro).mul(smoothstep(0.22, 0.5, altitude)),
  );

  surface = mix(
    surface,
    forest,
    smoothstep(0.16, 0.34, altitude).mul(smoothstep(0.5, 0.72, flatness)).mul(0.75),
  );

  surface = mix(surface, rockShade, smoothstep(0.46, 0.64, altitude.add(detail.mul(0.06))));
  surface = mix(surface, rockShade, smoothstep(0.34, 0.62, steep));

  const screeMask = smoothstep(0.42, 0.7, steep)
    .mul(smoothstep(0.35, 0.7, flatness))
    .mul(detail.mul(0.5).add(0.5));
  surface = mix(surface, scree, screeMask.mul(0.5));

  const snowMask = smoothstep(
    0.56,
    0.78,
    altitude.add(detail.mul(0.08)).add(grain.mul(0.05)),
  ).mul(smoothstep(0.45, 0.75, flatness));
  const snowColor = mix(snow, snowDeep, smoothstep(0.2, 0.7, grain).mul(0.6));
  surface = mix(surface, snowColor, snowMask);

  // 低洼平地压暗（廉价的水汽代理）
  const cavity = smoothstep(0.24, 0.06, altitude).mul(flatness);
  surface = surface.mul(cavity.mul(0.32).oneMinus());

  surface = surface.mul(macro.mul(0.5).add(0.5).mul(0.3).add(0.84));
  surface = surface.mul(grain.mul(0.5).add(0.5).mul(0.12).add(0.94));

  material.colorNode = surface;
  material.roughnessNode = mix(float(0.95), float(0.72), snowMask);

  // 远景衰减细节法线，避免远处噪声闪烁
  const detailFade = smoothstep(420, 60, distance);
  const grainFade = smoothstep(180, 40, distance);
  const reliefStrength = mix(
    mix(float(0.25), float(0.55), steep),
    float(0.04),
    snowMask,
  );
  const relief = Fn(() => {
    const r = float(0).toVar();

    If(detailFade.greaterThan(0.01), () => {
      r.assign(mx_noise_float(positionWorld.mul(0.6)));

      If(grainFade.greaterThan(0.01), () => {
        r.addAssign(mx_noise_float(positionWorld.mul(1.7)).mul(0.5).mul(grainFade));
      });
    });

    return r;
  })();

  material.normalNode = bumpNormal(relief, reliefStrength.mul(detailFade).mul(0.25));

  return material;
}

/**
 * 地形组件：封装 three 的 TerrainGenerator。
 *
 * 职责：
 * - 用种子等参数烘焙程序化地形网格（含热侵蚀与 TSL 材质）；
 * - 维护可编辑的高度场，支持刷子落笔实时改写高度、位置与法线；
 * - 以「笔触列表」表达编辑历史，重建时按序回放，天然支持撤销重做与场景序列化；
 * - 提供高度采样、射线拾取与刷子光标圆环。
 */
export class TerrainComponent {
  /** 地形网格容器。 */
  readonly root = new THREE.Group();
  private readonly scene: THREE.Scene;
  private readonly generator: TerrainGenerator;
  private readonly cursor: THREE.LineLoop;
  private mesh: THREE.Mesh | null = null;
  private heights: Float32Array | null = null;
  private baseHeights: Float32Array | null = null;
  private state: TerrainState;
  private strokes: TerrainStroke[] = [];
  private bakeKey = '';
  private gridSize = 0;
  private cellSize = 0;
  private heightMax = 0;

  constructor(scene: THREE.Scene, state: TerrainState) {
    this.scene = scene;
    this.state = { ...state, strokes: [] };

    this.root.name = 'TerrainRoot';
    this.root.visible = false;
    scene.add(this.root);

    const cursorGeometry = new THREE.BufferGeometry();
    cursorGeometry.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(CURSOR_SEGMENTS * 3), 3).setUsage(
        THREE.DynamicDrawUsage,
      ),
    );
    this.cursor = new THREE.LineLoop(
      cursorGeometry,
      new THREE.LineBasicMaterial({
        color: 0x4dabf7,
        transparent: true,
        opacity: 0.9,
        depthTest: false,
      }),
    );
    this.cursor.name = 'TerrainBrushCursor';
    this.cursor.visible = false;
    this.cursor.renderOrder = 999;
    this.cursor.frustumCulled = false;
    scene.add(this.cursor);

    this.generator = new TerrainGenerator();
    // 用不带硬编码大气透视的材质替换内置材质，远景雾霾统一由场景雾控制。
    this.generator.material = createTerrainMaterial(
      this.generator.minHeight,
      this.generator.maxHeight,
    );
  }

  get enabled(): boolean {
    return this.root.visible;
  }

  get strokeCount(): number {
    return this.strokes.length;
  }

  /** 应用完整地形状态：参数变化则重新烘焙，随后按序回放所有笔触。 */
  apply(state: TerrainState): void {
    this.state = { ...state, strokes: (state.strokes ?? []).map((stroke) => ({ ...stroke })) };
    if (!state.enabled) {
      this.clear();
      return;
    }
    if (bakeKeyOf(this.state) !== this.bakeKey) this.bake();
    this.replay();
    this.root.visible = true;
  }

  /** 隐藏地形并清空笔触缓存（场景卸载时调用）。 */
  clear(): void {
    this.root.visible = false;
    this.cursor.visible = false;
    this.strokes = [];
  }

  /** 实时落笔：写入高度场并局部刷新几何与着色分带。 */
  paint(stroke: TerrainStroke): void {
    if (!this.heights || !this.root.visible) return;
    this.strokes.push({ ...stroke });
    const bounds = this.applyStroke(stroke);
    if (!bounds) return;
    this.commitSurface(bounds);
    this.refreshHeightRange();
  }

  /** 双线性采样地表高度。 */
  sampleHeight(x: number, z: number): number {
    const heights = this.heights;
    const size = this.state.size;
    const N = this.gridSize;
    if (!heights || N < 2) return 0;
    const segments = N - 1;
    const half = size * 0.5;
    const fx = Math.max(0, Math.min(segments, ((x + half) / size) * segments));
    const fz = Math.max(0, Math.min(segments, ((z + half) / size) * segments));
    const ix = Math.min(N - 2, Math.floor(fx));
    const iz = Math.min(N - 2, Math.floor(fz));
    const tx = fx - ix;
    const tz = fz - iz;
    const h00 = heights[iz * N + ix];
    const h10 = heights[iz * N + ix + 1];
    const h01 = heights[(iz + 1) * N + ix];
    const h11 = heights[(iz + 1) * N + ix + 1];
    return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
  }

  /**
   * 射线与地表求交。
   *
   * 对整张地形网格做逐三角形求交在每次指针移动时都太贵，这里先算出射线与地形
   * 水平范围的进出距离，再沿射线以半个格子为步长行进，找到穿过地表的位置后
   * 二分逼近，代价只与射线长度相关。
   */
  raycast(ray: THREE.Ray): THREE.Vector3 | null {
    if (!this.heights || !this.root.visible) return null;
    const half = this.state.size * 0.5;
    const origin = ray.origin;
    const direction = ray.direction;

    // 相机通常在方形范围内，此时 intersectBox 返回的是出射点，不能当作起点，
    // 所以这里直接对 XZ 两侧做 slab 求交，得到射线在范围内的距离区间。
    let tEnter = 0;
    let tExit = Infinity;
    const clipAxis = (o: number, d: number): boolean => {
      if (Math.abs(d) < 1e-6) return o >= -half && o <= half;
      const t1 = (-half - o) / d;
      const t2 = (half - o) / d;
      if (Math.min(t1, t2) > tEnter) tEnter = Math.min(t1, t2);
      if (Math.max(t1, t2) < tExit) tExit = Math.max(t1, t2);
      return tEnter <= tExit;
    };
    if (!clipAxis(origin.x, direction.x) || !clipAxis(origin.z, direction.z)) return null;
    if (tEnter > tExit) return null;

    const step = Math.max(this.cellSize * 0.5, 0.2);
    const end = Math.min(tExit, this.state.size * 4);
    let start = Math.max(0, tEnter);
    // 相机高于地形顶部时，直接从顶面高度开始行进，省掉一大段空走。
    const top = this.heightMax + 1;
    if (direction.y < -1e-6 && origin.y > top) {
      const tTop = (top - origin.y) / direction.y;
      if (tTop > start) start = tTop;
    }
    if (start > end) return null;
    // 起点已经埋在地表之下，说明相机在丘陵内部，此时无法判断落点。
    if (start <= 0 && origin.y <= this.sampleHeight(origin.x, origin.z)) return null;

    let previous = start;
    for (let distance = start; distance <= end; distance += step) {
      const x = origin.x + direction.x * distance;
      const z = origin.z + direction.z * distance;
      const y = origin.y + direction.y * distance;
      if (y <= this.sampleHeight(x, z)) {
        let low = previous;
        let high = distance;
        for (let i = 0; i < 12; i += 1) {
          const mid = (low + high) * 0.5;
          const mx = origin.x + direction.x * mid;
          const mz = origin.z + direction.z * mid;
          const my = origin.y + direction.y * mid;
          if (my <= this.sampleHeight(mx, mz)) high = mid;
          else low = mid;
        }
        const hit = (low + high) * 0.5;
        return new THREE.Vector3(
          origin.x + direction.x * hit,
          origin.y + direction.y * hit,
          origin.z + direction.z * hit,
        );
      }
      previous = distance;
    }
    return null;
  }

  /** 刷新刷子光标圆环；传 null 隐藏。 */
  updateCursor(point: { x: number; z: number } | null, radius: number): void {
    if (!point || !this.root.visible) {
      this.cursor.visible = false;
      return;
    }
    const attribute = this.cursor.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let index = 0; index < CURSOR_SEGMENTS; index += 1) {
      const angle = (index / CURSOR_SEGMENTS) * Math.PI * 2;
      const x = point.x + Math.cos(angle) * radius;
      const z = point.z + Math.sin(angle) * radius;
      attribute.setXYZ(index, x, this.sampleHeight(x, z) + CURSOR_OFFSET, z);
    }
    attribute.needsUpdate = true;
    this.cursor.visible = true;
  }

  dispose(): void {
    this.clear();
    this.scene.remove(this.root);
    this.scene.remove(this.cursor);
    this.root.clear();
    this.cursor.geometry.dispose();
    (this.cursor.material as THREE.Material).dispose();
    this.generator.dispose();
    this.generator.material.dispose();
    this.mesh = null;
    this.heights = null;
    this.baseHeights = null;
  }

  private bake(): void {
    const state = this.state;
    const segments = clampSegments(state.segments);
    Object.assign(this.generator.parameters, {
      seed: state.seed,
      size: state.size,
      segments,
      heightScale: state.heightScale,
      erosion: state.erosion,
    });

    // 重建前先释放旧几何，避免反复调参时 GPU 侧资源堆积。
    this.generator.dispose();
    const group = this.generator.build();
    this.root.clear();
    this.root.add(group);

    const mesh = group.children[0];
    this.mesh = mesh instanceof THREE.Mesh ? mesh : null;
    // 地形总是覆盖整个地面，关闭视锥裁剪，避免高度变化后包围球过期导致被裁掉。
    if (this.mesh) this.mesh.frustumCulled = false;
    const heights = this.generator.heights ?? null;
    this.heights = heights;
    this.gridSize = this.generator.gridSize ?? segments + 1;
    this.cellSize = state.size / segments;
    // 先做平原化再快照基准高度：笔触回放叠加在「平原 + 边缘山体」之上。
    this.shapePlainCore();
    this.baseHeights = heights ? new Float32Array(heights) : null;
    this.bakeKey = bakeKeyOf(state);
  }

  /**
   * 平原化：中央 plainRatio 区域压平到 0（与世界地面齐平），
   * 向外到边缘用 smoothstep 逐渐恢复原始起伏并叠加抬升，形成一圈环形的山体。
   */
  private shapePlainCore(): void {
    const heights = this.heights;
    const N = this.gridSize;
    const ratio = this.state.plainRatio;
    if (!heights || N < 2 || ratio <= 0) return;
    const half = this.state.size * 0.5;
    const cell = this.cellSize;
    const band = Math.max(1e-6, 1 - Math.min(ratio, 0.95));
    const lift = this.state.heightScale * RIM_LIFT_GAIN;
    for (let iz = 0; iz < N; iz += 1) {
      const z = iz * cell - half;
      for (let ix = 0; ix < N; ix += 1) {
        const index = iz * N + ix;
        const x = ix * cell - half;
        const t = Math.max(Math.abs(x), Math.abs(z)) / half;
        if (t <= ratio) {
          heights[index] = 0;
          continue;
        }
        const u = Math.min(1, (t - ratio) / band);
        const weight = u * u * (3 - 2 * u);
        heights[index] = (heights[index] + lift) * weight;
      }
    }
  }

  private replay(): void {
    const heights = this.heights;
    const base = this.baseHeights;
    if (!heights || !base) return;
    heights.set(base);
    this.strokes = [];
    for (const stroke of this.state.strokes) {
      this.strokes.push({ ...stroke });
      this.applyStroke(stroke);
    }
    const last = this.gridSize - 1;
    this.commitSurface([0, last, 0, last]);
    this.refreshHeightRange();
  }

  private applyStroke(stroke: TerrainStroke): StrokeBounds | null {
    const heights = this.heights;
    const N = this.gridSize;
    const strength = Math.max(0, stroke.strength);
    if (!heights || N < 2 || strength <= 0) return null;

    const cell = this.cellSize;
    const half = this.state.size * 0.5;
    const radius = Math.max(stroke.radius, cell);
    const radiusSquared = radius * radius;
    const ix0 = Math.max(0, Math.floor((stroke.x - radius + half) / cell));
    const ix1 = Math.min(N - 1, Math.ceil((stroke.x + radius + half) / cell));
    const iz0 = Math.max(0, Math.floor((stroke.z - radius + half) / cell));
    const iz1 = Math.min(N - 1, Math.ceil((stroke.z + radius + half) / cell));
    if (ix1 < ix0 || iz1 < iz0) return null;

    const target = stroke.target ?? 0;
    const width = ix1 - ix0 + 1;
    // 平滑模式以落笔前的快照为准，避免边遍历边写入造成的方向性偏移。
    const snapshot =
      stroke.mode === 'smooth' ? new Float32Array(width * (iz1 - iz0 + 1)) : null;
    if (snapshot) {
      for (let iz = iz0; iz <= iz1; iz += 1) {
        for (let ix = ix0; ix <= ix1; ix += 1) {
          snapshot[(iz - iz0) * width + (ix - ix0)] = heights[iz * N + ix];
        }
      }
    }
    const read = (ix: number, iz: number): number => {
      if (snapshot && ix >= ix0 && ix <= ix1 && iz >= iz0 && iz <= iz1) {
        return snapshot[(iz - iz0) * width + (ix - ix0)];
      }
      return heights[iz * N + ix];
    };

    for (let iz = iz0; iz <= iz1; iz += 1) {
      const worldZ = iz * cell - half;
      const dz = worldZ - stroke.z;
      for (let ix = ix0; ix <= ix1; ix += 1) {
        const worldX = ix * cell - half;
        const dx = worldX - stroke.x;
        const distanceSquared = dx * dx + dz * dz;
        if (distanceSquared > radiusSquared) continue;
        const normalized = Math.sqrt(distanceSquared) / radius;
        const falloff = (1 - normalized * normalized) ** 2;
        if (falloff <= 0) continue;

        const index = iz * N + ix;
        if (stroke.mode === 'raise') {
          heights[index] += falloff * strength * 2;
        } else if (stroke.mode === 'lower') {
          heights[index] -= falloff * strength * 2;
        } else if (stroke.mode === 'flatten') {
          heights[index] += (target - heights[index]) * Math.min(1, falloff * strength * 1.5);
        } else {
          const left = Math.max(0, ix - 1);
          const right = Math.min(N - 1, ix + 1);
          const back = Math.max(0, iz - 1);
          const front = Math.min(N - 1, iz + 1);
          const average =
            (read(left, iz) + read(right, iz) + read(ix, back) + read(ix, front)) * 0.25;
          heights[index] +=
            (average - heights[index]) * Math.min(1, falloff * strength * 1.5);
        }
      }
    }
    return [ix0, ix1, iz0, iz1];
  }

  /**
   * 把高度场写回几何体并重算法线。
   *
   * 位置只需更新改动区域，法线还要多一圈邻居（法线由高度梯度求得），
   * 因此两者分开记录更新范围，避免每帧上传整块网格。
   */
  private commitSurface([ix0, ix1, iz0, iz1]: StrokeBounds): void {
    const mesh = this.mesh;
    const heights = this.heights;
    if (!mesh || !heights) return;
    const N = this.gridSize;
    const cell = this.cellSize;
    const position = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const normal = mesh.geometry.getAttribute('normal') as THREE.BufferAttribute;
    const positions = position.array as Float32Array;
    const normals = normal.array as Float32Array;

    const px0 = Math.max(0, ix0);
    const px1 = Math.min(N - 1, ix1);
    const pz0 = Math.max(0, iz0);
    const pz1 = Math.min(N - 1, iz1);
    for (let iz = pz0; iz <= pz1; iz += 1) {
      for (let ix = px0; ix <= px1; ix += 1) {
        positions[(iz * N + ix) * 3 + 1] = heights[iz * N + ix];
      }
    }

    const nx0 = Math.max(0, px0 - 1);
    const nx1 = Math.min(N - 1, px1 + 1);
    const nz0 = Math.max(0, pz0 - 1);
    const nz1 = Math.min(N - 1, pz1 + 1);
    for (let iz = nz0; iz <= nz1; iz += 1) {
      for (let ix = nx0; ix <= nx1; ix += 1) {
        const offset = iz * N + ix;
        const left = Math.max(0, ix - 1);
        const right = Math.min(N - 1, ix + 1);
        const back = Math.max(0, iz - 1);
        const front = Math.min(N - 1, iz + 1);
        const dx =
          (heights[iz * N + left] - heights[iz * N + right]) / ((right - left) * cell);
        const dz =
          (heights[back * N + ix] - heights[front * N + ix]) / ((front - back) * cell);
        const length = Math.hypot(dx, 1, dz);
        normals[offset * 3] = dx / length;
        normals[offset * 3 + 1] = 1 / length;
        normals[offset * 3 + 2] = dz / length;
      }
    }

    position.clearUpdateRanges();
    normal.clearUpdateRanges();
    for (let iz = pz0; iz <= pz1; iz += 1) {
      position.addUpdateRange((iz * N + px0) * 3, (px1 - px0 + 1) * 3);
    }
    for (let iz = nz0; iz <= nz1; iz += 1) {
      normal.addUpdateRange((iz * N + nx0) * 3, (nx1 - nx0 + 1) * 3);
    }
    position.needsUpdate = true;
    normal.needsUpdate = true;
  }

  /** 把当前高度范围同步给地形材质，让草甸/岩石/雪线的分带跟随真实地形。 */
  private refreshHeightRange(): void {
    const heights = this.heights;
    if (!heights) return;
    let min = Infinity;
    let max = -Infinity;
    for (let index = 0; index < heights.length; index += 1) {
      const value = heights[index];
      if (value < min) min = value;
      if (value > max) max = value;
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) return;
    if (max - min < MIN_HEIGHT_SPAN) max = min + MIN_HEIGHT_SPAN;
    this.heightMax = max;
    this.generator.minHeight.value = min;
    this.generator.maxHeight.value = max;
    this.generator.minY = min;
    this.generator.maxY = max;
  }
}