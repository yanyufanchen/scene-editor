/**
 * 标绘工具组件：几何构建与流动驱动。
 *
 * 仅负责「由点列 / 参数生成几何体」与「按流动描述推进纹理偏移」，
 * 贴图生成见 `plotTextures.ts`，具体资源形态见参数模型组件。
 */
import * as THREE from 'three';
import type { Vec2 } from '@scene/shared';

/** 标绘贴图流动描述：沿哪个轴、以多快速度推进偏移。 */
export interface PlotFlowDescriptor {
  axis: 'x' | 'y';
  /** 正值为 +u/+v 方向推进，负值为反向推进。 */
  speed: number;
}

/** 为纹理写入流动描述，供 `animateFlowTextures` 逐帧推进。 */
export function markFlow(texture: THREE.Texture, axis: 'x' | 'y', speed: number): void {
  const flow: PlotFlowDescriptor = { axis, speed };
  texture.userData.plotFlow = flow;
}

function wrap01(value: number): number {
  return ((value % 1) + 1) % 1;
}

/** 对点列进行 Catmull-Rom 样条插值，返回平滑采样点。 */
export function sampleCatmullRom(points: Vec2[], samplesPerSegment = 8): Vec2[] {
  if (points.length < 2) return points;
  const vecs = points.map((p) => new THREE.Vector2(p.x, p.z));
  const curve = new THREE.CatmullRomCurve3(
    vecs.map((v) => new THREE.Vector3(v.x, 0, v.y)),
    false,
    'catmullrom',
    0.5,
  );
  const segments = Math.max(1, points.length - 1) * samplesPerSegment;
  return curve.getSpacedPoints(segments).map((v) => ({ x: v.x, z: v.z }));
}

/** 电子围栏：沿点列逐段生成竖向渐变墙片。 */
export function buildFenceGeometry(points: Vec2[], height: number): THREE.BufferGeometry {
  const pts = points.length >= 2 ? points : [{ x: 0, z: 0 }, { x: 1, z: 0 }];
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < pts.length - 1; i += 1) {
    const a = pts[i];
    const b = pts[i + 1];
    const base = positions.length / 3;
    // 底部两个顶点
    positions.push(a.x, 0, a.z, b.x, 0, b.z);
    // 顶部两个顶点
    positions.push(a.x, height, a.z, b.x, height, b.z);
    uvs.push(0, 0, 1, 0, 0, 1, 1, 1);
    indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** 管道：沿点列样条曲线生成管状几何体。 */
export function buildPipeGeometry(
  points: Vec2[],
  radius: number,
  tubularSegments = 96,
  radialSegments = 16,
): THREE.BufferGeometry {
  const pts = points.length >= 2 ? points : [{ x: 0, z: 0 }, { x: 1, z: 0 }];
  const curve = new THREE.CatmullRomCurve3(
    pts.map((p) => new THREE.Vector3(p.x, radius, p.z)),
    false,
    'catmullrom',
    0.5,
  );
  return new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
}

/** 流光路引：沿样条曲线生成贴地宽曲线面片（带宽度与 UV 映射）。 */
export function buildFlowLineGeometry(
  points: Vec2[],
  width: number,
  samplesPerSegment = 6,
): THREE.BufferGeometry {
  const samples = sampleCatmullRom(points, samplesPerSegment);
  if (samples.length < 2) {
    return new THREE.PlaneGeometry(width, width).rotateX(-Math.PI / 2);
  }
  const half = width / 2;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const lengthTo = (index: number): number => {
    let length = 0;
    for (let i = 0; i < index; i += 1) {
      const a = samples[i];
      const b = samples[i + 1];
      length += Math.hypot(b.x - a.x, b.z - a.z);
    }
    return length;
  };
  const totalLength = lengthTo(samples.length - 1);

  samples.forEach((point, index) => {
    const before = samples[Math.max(0, index - 1)];
    const after = samples[Math.min(samples.length - 1, index + 1)];
    const dx = after.x - before.x;
    const dz = after.z - before.z;
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len;
    const nz = dx / len;

    positions.push(point.x + nx * half, 0.05, point.z + nz * half);
    positions.push(point.x - nx * half, 0.05, point.z - nz * half);

    const v = totalLength > 0 ? lengthTo(index) / totalLength : 0;
    uvs.push(0, v, 1, v);

    if (index < samples.length - 1) {
      const base = index * 2;
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** 依据纹理自带的 `userData.plotFlow` 描述推进其采样偏移。 */
function advanceTextureFlow(texture: THREE.Texture | null | undefined, delta: number): void {
  const flow = texture?.userData?.plotFlow as PlotFlowDescriptor | undefined;
  if (!texture || !flow) return;
  if (flow.axis === 'x') {
    texture.offset.x = wrap01(texture.offset.x + delta * flow.speed);
  } else {
    texture.offset.y = wrap01(texture.offset.y + delta * flow.speed);
  }
}

/**
 * 每帧推进标绘纹理偏移，实现围栏流光、管道光脉冲、流光箭头沿各自
 * 路线方向流动的效果。基础贴图（map）与自发光贴图（emissiveMap）
 * 均可携带流动描述，二者独立推进。
 */
export function animateFlowTextures(root: THREE.Object3D, delta: number): void {
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    const material = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as
      | THREE.MeshStandardMaterial
      | undefined;
    if (!material) return;
    advanceTextureFlow(material.map, delta);
    advanceTextureFlow(material.emissiveMap, delta);
  });
}