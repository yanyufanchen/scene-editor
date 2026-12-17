/**
 * 路网几何构建器（Road Network Geometry）。
 *
 * 场景路网模型（单模型 + props.network 存节点 / 边）在渲染时整体重建：
 * - 每条边按 `RoadProfile` 扫掠成带状路面（含自带人行道与路灯）；
 * - 共享节点的多路段自动合并为「圆角路口」（凸包 + 倒角 + 裙边 + 斑马线 + 停止线）；
 * - 相邻且同剖面、夹角较小的两段自动合并成一条连续路径（关节圆弧过渡）。
 *
 * 与 `roadPlotBuilder` 的分工：这里负责路网拓扑级拼接（节点 / 边 / 路口），
 * 单段带状几何与程序化材质统一复用 `roadPlotBuilder`。
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { StreetlightGenerator } from 'three/examples/jsm/generators/city/StreetlightGenerator.js';
import { roadProfileOf, roadSegmentPoints, roadSegmentStyle } from '@scene/shared';
import type {
  RoadNetwork,
  RoadNetworkNode,
  RoadNetworkSegment,
  RoadProfile,
  Vec2,
} from '@scene/shared';
import {
  buildEdgeGeometry,
  buildPathSamples,
  createAsphaltMaterial,
  createConcreteMaterial,
  createCrosswalkMaterial,
  createCurbMaterial,
  createJunctionMaterial,
  createZebraMaterial,
  pathFrames,
  roadMaterialSlots,
  roadSurfaceWidth,
} from './roadPlotBuilder';
import type { HeightSampler, PathFrame } from './roadPlotBuilder';

/** 路网整体重建入参。 */
export interface RoadNetworkBuildOptions {
  network: RoadNetwork;
  kind?: 'road' | 'sidewalk' | 'mixed';
  width?: number;
  lanes?: number;
  height?: number;
  curbWidth?: number;
  color?: string;
  roughness?: number;
  metalness?: number;
  sampleHeight?: HeightSampler | null;
}

interface PathPoint {
  x: number;
  y: number;
  z: number;
}

interface RoadEdge {
  segment: RoadNetworkSegment;
  profile: RoadProfile;
  samples: PathPoint[];
  length: number;
}

interface RoadArm {
  dx: number;
  dz: number;
  halfWidth: number;
  length: number;
  profile: RoadProfile;
  edgeIndex: number;
  at: 'from' | 'to';
}

interface JoinInfo {
  tangent: number;
  radius: number;
}

interface MergePlan {
  arms: [RoadArm, RoadArm];
  info: JoinInfo;
}

interface JunctionPart {
  geometry: THREE.BufferGeometry;
  materialIndex: number;
}

interface ApronProfile {
  width: number;
  height: number;
  thickness: number;
}

function rotate90(v: Vec2): Vec2 {
  return { x: -v.z, z: v.x };
}

function lineIntersect(
  p1: Vec2,
  d1: Vec2,
  p2: Vec2,
  d2: Vec2,
): Vec2 | null {
  const cross = (a: Vec2, b: Vec2): number => a.x * b.z - a.z * b.x;
  const denominator = cross(d1, d2);
  if (Math.abs(denominator) < 1e-9) return null;
  const t = cross({ x: p2.x - p1.x, z: p2.z - p1.z }, d2) / denominator;
  return { x: p1.x + t * d1.x, z: p1.z + t * d1.z };
}

const SAMPLE_SPACING = 2;
const ROAD_MIN_LENGTH = 0.6;
const JUNCTION_LIFT = 0.034;
const JUNCTION_EDGE_LIFT = 0.018;
const JUNCTION_CORNER_LIMIT = 8;
const JUNCTION_CORNER_LENGTH_RATIO = 0.85;
const JUNCTION_FILLET_RATIO = 1.4;
const JUNCTION_FILLET_OUTER_RATIO = 0.55;
const JUNCTION_FILLET_STEP = 0.16;
const JUNCTION_CORNER_MERGE = 0.06;
const JUNCTION_APRON_SINK = 0.01;
const ROAD_TRIM_RATIO = 0.82;
const JOIN_MAX_DEFLECTION = (160 * Math.PI) / 180;
const JOIN_RADIUS_RATIO = 2;
const JOIN_RADIUS_MIN = 3;
const JOIN_MIN_RADIUS_RATIO = 1.4;
const JOIN_MAX_TANGENT_RATIO = 0.7;
const JOIN_ARC_STEP = 0.5;
const JUNCTION_STRAIGHT_TOLERANCE = 0.12;
const CROSSWALK_GAP = 0.6;
const CROSSWALK_LENGTH = 2.7;
const ZEBRA_PERIOD = 0.9;
const ZEBRA_DUTY = 0.5;
const CROSSWALK_LIFT = 0.012;
const STOP_LINE_WIDTH = 0.35;
const STOP_LINE_GAP = 0.3;

function debugLog(...args: unknown[]): void {
  const flag = (globalThis as { __ROAD_DEBUG__?: boolean }).__ROAD_DEBUG__;
  if (flag) console.log(...args);
}

/** 边剖面：路网样式给默认值，边的宽度 / 车道与整体选项覆盖。 */
function edgeProfile(
  network: RoadNetwork,
  segment: RoadNetworkSegment,
  options: RoadNetworkBuildOptions,
): RoadProfile {
  const profile: RoadProfile = { ...roadProfileOf(roadSegmentStyle(network, segment)) };
  if (segment.width > 0) profile.width = segment.width;
  else if ((options.width ?? 0) > 0) profile.width = options.width as number;
  if (segment.lanes > 0) profile.lanes = segment.lanes;
  else if (profile.lanes > 0 && (options.lanes ?? 0) > 0) profile.lanes = options.lanes as number;
  if (profile.style === 'SIDEWALK') {
    if ((options.height ?? 0) > 0) profile.topHeight = options.height as number;
    if ((options.curbWidth ?? 0) > 0) profile.curbWidth = options.curbWidth as number;
  }
  return profile;
}

/** 二维点集凸包（Andrew 单调链）。 */
function convexHull(points: Vec2[]): Vec2[] {
  const sorted = points.slice().sort((a, b) => (a.x === b.x ? a.z - b.z : a.x - b.x));
  if (sorted.length <= 2) return sorted;
  const cross = (o: Vec2, a: Vec2, b: Vec2): number =>
    (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
  const build = (list: Vec2[]): Vec2[] => {
    const hull: Vec2[] = [];
    list.forEach((point) => {
      while (hull.length >= 2 && cross(hull[hull.length - 2], hull[hull.length - 1], point) <= 0) {
        hull.pop();
      }
      hull.push(point);
    });
    hull.pop();
    return hull;
  };
  return [...build(sorted), ...build(sorted.slice().reverse())];
}

/** 路口角点圆弧倒角：返回内切圆角点列（退化时返回原角点）。 */
function filletCorner(corner: Vec2, p1: Vec2, p2: Vec2, radiusBase: number): Vec2[] {
  const d1 = Math.hypot(p1.x - corner.x, p1.z - corner.z);
  const d2 = Math.hypot(p2.x - corner.x, p2.z - corner.z);
  if (d1 < 1e-3 || d2 < 1e-3) return [corner];
  const u1 = { x: (p1.x - corner.x) / d1, z: (p1.z - corner.z) / d1 };
  const u2 = { x: (p2.x - corner.x) / d2, z: (p2.z - corner.z) / d2 };
  const dot = Math.min(1, Math.max(-1, u1.x * u2.x + u1.z * u2.z));
  const phi = Math.acos(dot);
  if (phi < 0.05 || phi > Math.PI - 0.05) return [corner];
  const halfAngle = phi / 2;
  let radius = Math.min(radiusBase, d1 * 0.9, d2 * 0.9);
  let tangent = radius / Math.tan(halfAngle);
  const maxTangent = Math.min(d1, d2) * 0.9;
  if (tangent > maxTangent) {
    tangent = maxTangent;
    radius = tangent * Math.tan(halfAngle);
  }
  if (radius < 0.05) return [corner];
  const t1 = { x: corner.x + u1.x * tangent, z: corner.z + u1.z * tangent };
  const t2 = { x: corner.x + u2.x * tangent, z: corner.z + u2.z * tangent };
  const bisector = { x: u1.x + u2.x, z: u1.z + u2.z };
  const bisectorLength = Math.hypot(bisector.x, bisector.z);
  if (bisectorLength < 1e-6) return [corner];
  const centerDistance = radius / Math.sin(halfAngle);
  const cx = corner.x + (bisector.x / bisectorLength) * centerDistance;
  const cz = corner.z + (bisector.z / bisectorLength) * centerDistance;
  const start = Math.atan2(t1.z - cz, t1.x - cx);
  const end = Math.atan2(t2.z - cz, t2.x - cx);
  let sweep = end - start;
  while (sweep > Math.PI) sweep -= Math.PI * 2;
  while (sweep < -Math.PI) sweep += Math.PI * 2;
  const steps = Math.min(8, Math.max(2, Math.ceil(Math.abs(sweep) / JUNCTION_FILLET_STEP)));
  const points: Vec2[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const angle = start + (sweep * i) / steps;
    points.push({ x: cx + Math.cos(angle) * radius, z: cz + Math.sin(angle) * radius });
  }
  return points;
}

/** 关节圆弧：合并节点处两段之间的圆滑过渡采样点（含高程）。 */
function joinArc(
  corner: RoadNetworkNode,
  from: PathPoint,
  to: PathPoint,
  radius: number,
  sampleHeight: HeightSampler | null,
): PathPoint[] {
  const d1 = Math.hypot(from.x - corner.x, from.z - corner.z);
  const d2 = Math.hypot(to.x - corner.x, to.z - corner.z);
  if (d1 < 1e-3 || d2 < 1e-3 || radius <= 0) return [];
  const u1 = { x: (from.x - corner.x) / d1, z: (from.z - corner.z) / d1 };
  const u2 = { x: (to.x - corner.x) / d2, z: (to.z - corner.z) / d2 };
  const dot = Math.min(1, Math.max(-1, u1.x * u2.x + u1.z * u2.z));
  const phi = Math.acos(dot);
  if (phi < 1e-3 || phi > Math.PI - 1e-3) return [];
  const bisector = { x: u1.x + u2.x, z: u1.z + u2.z };
  const bisectorLength = Math.hypot(bisector.x, bisector.z);
  if (bisectorLength < 1e-6) return [];
  const centerDistance = radius / Math.sin(phi / 2);
  const cx = corner.x + (bisector.x / bisectorLength) * centerDistance;
  const cz = corner.z + (bisector.z / bisectorLength) * centerDistance;
  const start = Math.atan2(from.z - cz, from.x - cx);
  const end = Math.atan2(to.z - cz, to.x - cx);
  let sweep = end - start;
  while (sweep > Math.PI) sweep -= Math.PI * 2;
  while (sweep < -Math.PI) sweep += Math.PI * 2;
  const steps = Math.max(2, Math.ceil((Math.abs(sweep) * radius) / JOIN_ARC_STEP));
  const points: PathPoint[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const angle = start + (sweep * i) / steps;
    const x = cx + Math.cos(angle) * radius;
    const z = cz + Math.sin(angle) * radius;
    const t = i / steps;
    const y = sampleHeight ? sampleHeight(x, z) : from.y + (to.y - from.y) * t;
    points.push({ x, y, z });
  }
  return points;
}

function closeEnough(x: number, y: number): boolean {
  return Math.abs(x - y) < 0.05;
}

/** 两段剖面是否一致（决定能否合并为连续路径）。 */
function sameProfile(a: RoadProfile, b: RoadProfile): boolean {
  const sameSidewalk =
    (a.sidewalk === null && b.sidewalk === null) ||
    (a.sidewalk !== null &&
      b.sidewalk !== null &&
      closeEnough(a.sidewalk.width, b.sidewalk.width) &&
      closeEnough(a.sidewalk.height, b.sidewalk.height) &&
      closeEnough(a.sidewalk.curbWidth, b.sidewalk.curbWidth));
  return (
    a.surface === b.surface &&
    a.style === b.style &&
    closeEnough(a.width, b.width) &&
    a.lanes === b.lanes &&
    closeEnough(a.topHeight, b.topHeight) &&
    closeEnough(a.lift, b.lift) &&
    closeEnough(a.curbWidth, b.curbWidth) &&
    sameSidewalk
  );
}

/** 臂的外轮廓半宽（含人行道）。 */
function armFootprint(arm: RoadArm): number {
  const sidewalk = arm.profile.sidewalk;
  return arm.halfWidth + (sidewalk ? Math.max(0, sidewalk.width) : 0);
}

/** 关节几何参数：切线外延与圆弧半径（过大则退回 null）。 */
function joinInfo(
  phi: number,
  halfWidth: number,
  outer: number,
  lengthA: number,
  lengthB: number,
): JoinInfo | null {
  if (phi < 1e-3) return null;
  const minRadius = Math.max(JOIN_RADIUS_MIN, JOIN_MIN_RADIUS_RATIO * outer);
  let radius = Math.max(JOIN_RADIUS_RATIO * halfWidth, minRadius);
  let tangent = radius / Math.tan(phi / 2);
  const maxTangent = Math.min(lengthA, lengthB) * JOIN_MAX_TANGENT_RATIO;
  if (tangent > maxTangent) {
    tangent = maxTangent;
    radius = tangent * Math.tan(phi / 2);
    if (radius < minRadius) return null;
  }
  return { tangent, radius };
}

function endKey(edgeIndex: number, at: 'from' | 'to'): string {
  return `${edgeIndex}:${at}`;
}

/** 该节点的臂集合是否构成真实路口（两臂对穿视为直通，不建路口）。 */
function junctionHasFace(arms: RoadArm[]): boolean {
  if (arms.length < 2) return false;
  if (arms.length > 2) return true;
  const delta = Math.abs(Math.atan2(arms[0].dz, arms[0].dx) - Math.atan2(arms[1].dz, arms[1].dx));
  const wrapped = Math.abs(Math.PI - Math.min(delta, Math.PI * 2 - delta));
  return wrapped >= JUNCTION_STRAIGHT_TOLERANCE;
}

/** 由节点与臂集合求路口凸包（含角点倒角）。 */
function junctionHull(node: RoadNetworkNode, arms: RoadArm[]): Vec2[] | null {
  if (arms.length < 2) return null;
  const directions = arms
    .map((arm) => {
      const normal = rotate90({ x: arm.dx, z: arm.dz });
      return { ...arm, nx: normal.x, nz: normal.z, angle: Math.atan2(arm.dz, arm.dx) };
    })
    .sort((a, b) => a.angle - b.angle);
  const maxHalfWidth = Math.max(...directions.map((arm) => arm.halfWidth));
  if (directions.length === 2) {
    const delta = Math.abs(directions[0].angle - directions[1].angle);
    if (Math.abs(Math.PI - delta) < JUNCTION_STRAIGHT_TOLERANCE) return null;
  }
  const faces = directions.map((arm, index) => {
    const half = arm.halfWidth;
    const transverse = directions.filter(
      (other, otherIndex) => otherIndex !== index && Math.abs(Math.sin(other.angle - arm.angle)) > 0.2,
    );
    const reach = transverse.length
      ? Math.max(...transverse.map((other) => other.halfWidth))
      : half;
    const ox = node.x + arm.dx * reach;
    const oz = node.z + arm.dz * reach;
    return {
      arm,
      left: { x: ox + arm.nx * half, z: oz + arm.nz * half },
      right: { x: ox - arm.nx * half, z: oz - arm.nz * half },
    };
  });
  const corners: Vec2[] = [];
  const filleted: Vec2[] = [];
  const cornerLimit = maxHalfWidth * JUNCTION_CORNER_LIMIT;
  for (let i = 0; i < faces.length; i += 1) {
    const current = faces[i];
    const next = faces[(i + 1) % faces.length];
    const corner = lineIntersect(
      current.left,
      { x: current.arm.dx, z: current.arm.dz },
      next.right,
      { x: next.arm.dx, z: next.arm.dz },
    );
    if (!corner) continue;
    const limit = Math.min(
      cornerLimit,
      Math.min(current.arm.length, next.arm.length) * JUNCTION_CORNER_LENGTH_RATIO,
    );
    if (Math.hypot(corner.x - node.x, corner.z - node.z) > limit) continue;
    const filletRadius = Math.max(
      Math.min(current.arm.halfWidth, next.arm.halfWidth) * JUNCTION_FILLET_RATIO,
      Math.min(armFootprint(current.arm), armFootprint(next.arm)) * JUNCTION_FILLET_OUTER_RATIO,
    );
    const arc = filletCorner(corner, current.left, next.right, filletRadius);
    if (arc.length <= 1) {
      corners.push(corner);
      continue;
    }
    corners.push(...arc);
    filleted.push(corner);
  }
  const sameCorner = (a: Vec2, b: Vec2): boolean =>
    Math.abs(a.x - b.x) < JUNCTION_CORNER_MERGE && Math.abs(a.z - b.z) < JUNCTION_CORNER_MERGE;
  faces.forEach((face) => {
    [face.left, face.right].forEach((point) => {
      if (filleted.some((corner) => sameCorner(point, corner))) return;
      corners.push(point);
    });
  });
  const hull = convexHull(corners);
  if (hull.length < 3) return null;
  return hull;
}

/** 路口铺装面几何（中心扇面）。 */
function buildJunctionGeometry(
  node: RoadNetworkNode,
  arms: RoadArm[],
  sampleHeight: HeightSampler | null,
  level: number,
): { geometry: THREE.BufferGeometry; hull: Vec2[] } | null {
  const hull = junctionHull(node, arms);
  if (!hull) return null;
  const surfaceAt = (x: number, z: number): number =>
    (sampleHeight ? sampleHeight(x, z) : node.y) + level;
  let centerX = 0;
  let centerZ = 0;
  hull.forEach((point) => {
    centerX += point.x;
    centerZ += point.z;
  });
  centerX /= hull.length;
  centerZ /= hull.length;
  const positions = [centerX, surfaceAt(centerX, centerZ) + JUNCTION_LIFT, centerZ];
  const uvs = [centerX / 4, centerZ / 4];
  hull.forEach((point) => {
    positions.push(point.x, surfaceAt(point.x, point.z) + JUNCTION_EDGE_LIFT, point.z);
    uvs.push(point.x / 4, point.z / 4);
  });
  const indices: number[] = [];
  for (let i = 0; i < hull.length; i += 1) {
    indices.push(0, ((i + 1) % hull.length) + 1, i + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  const normals: number[] = [];
  for (let i = 0; i < positions.length / 3; i += 1) normals.push(0, 1, 0);
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return { geometry, hull };
}

/** 凸多边形向内等距偏移（带斜接裁剪）。 */
function offsetConvexPolygon(points: Vec2[], distance: number): Vec2[] {
  const count = points.length;
  if (count < 3 || distance <= 0) return [];
  const edges: { ex: number; ez: number; nx: number; nz: number }[] = [];
  for (let i = 0; i < count; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % count];
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const length = Math.hypot(ex, ez);
    if (length <= 1e-6) return [];
    edges.push({ ex: ex / length, ez: ez / length, nx: ez / length, nz: -ex / length });
  }
  const result: Vec2[] = [];
  const maxMiter = distance * 2.5;
  for (let i = 0; i < count; i += 1) {
    const previous = edges[(i - 1 + count) % count];
    const current = edges[i];
    const vertex = points[i];
    const fromPrevious = { x: vertex.x + previous.nx * distance, z: vertex.z + previous.nz * distance };
    const fromCurrent = { x: vertex.x + current.nx * distance, z: vertex.z + current.nz * distance };
    const hit = lineIntersect(
      fromPrevious,
      { x: previous.ex, z: previous.ez },
      fromCurrent,
      { x: current.ex, z: current.ez },
    );
    if (!hit) {
      result.push(fromCurrent);
      continue;
    }
    const dx = hit.x - vertex.x;
    const dz = hit.z - vertex.z;
    const length = Math.hypot(dx, dz);
    if (length > maxMiter) {
      result.push({ x: vertex.x + (dx / length) * maxMiter, z: vertex.z + (dz / length) * maxMiter });
      continue;
    }
    result.push(hit);
  }
  return result;
}

/** 路口人行道裙边（凸包外扩 + 抬升人行道带 + 侧壁）。 */
function buildJunctionApron(
  node: RoadNetworkNode,
  hull: Vec2[],
  arms: RoadArm[],
  profile: ApronProfile,
  sampleHeight: HeightSampler | null,
  level: number,
  bandStartFor: (arm: RoadArm) => number,
): { top: THREE.BufferGeometry; wall: THREE.BufferGeometry } | null {
  const count = hull.length;
  if (count < 3) return null;
  const gapFor = (arm: RoadArm): number => {
    const start = bandStartFor(arm);
    if (!Number.isFinite(start)) return 0;
    return Math.max(0, start - junctionEdgeDistance(node, arm, hull));
  };
  const band = Math.max(0.2, profile.width, ...arms.map(gapFor));
  const outer = offsetConvexPolygon(hull, band);
  if (outer.length !== count) return null;

  const ground = (x: number, z: number): number => (sampleHeight ? sampleHeight(x, z) : node.y);
  const apronTop = (x: number, z: number): number =>
    ground(x, z) + level + profile.height - JUNCTION_APRON_SINK;
  const junctionTop = (x: number, z: number): number => ground(x, z) + level + JUNCTION_EDGE_LIFT;
  const apronBottom = (x: number, z: number): number => ground(x, z) - profile.thickness;

  const topPositions: number[] = [];
  const topUvs: number[] = [];
  const topIndices: number[] = [];
  const wallPositions: number[] = [];
  const wallUvs: number[] = [];
  const wallIndices: number[] = [];

  const signedArea = (points: { x: number; z: number }[]): number => {
    let area = 0;
    for (let i = 0; i < points.length; i += 1) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      area += a.x * b.z - b.x * a.z;
    }
    return area / 2;
  };
  interface ApronVertex {
    x: number;
    z: number;
    top: number;
    u: number;
    v: number;
  }
  const pushTop = (points: ApronVertex[]): void => {
    const base = topPositions.length / 3;
    points.forEach((point) => {
      topPositions.push(point.x, point.top, point.z);
      topUvs.push(point.u, point.v);
    });
    const ccw = signedArea(points) > 0;
    for (let i = 1; i < points.length - 1; i += 1) {
      if (ccw) topIndices.push(base, base + i + 1, base + i);
      else topIndices.push(base, base + i, base + i + 1);
    }
  };
  const pushWall = (
    a: Vec2,
    b: Vec2,
    topA: number,
    topB: number,
    bottomA: number,
    bottomB: number,
    ccw: boolean,
  ): void => {
    const base = wallPositions.length / 3;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    wallPositions.push(a.x, topA, a.z, b.x, topB, b.z, a.x, bottomA, a.z, b.x, bottomB, b.z);
    wallUvs.push(0, 1, length, 1, 0, 0, length, 0);
    if (ccw) {
      wallIndices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    } else {
      wallIndices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    }
  };

  const normals: Vec2[] = [];
  const lengths: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const a = hull[i];
    const b = hull[(i + 1) % count];
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const length = Math.hypot(ex, ez) || 1e-6;
    normals.push({ x: ez / length, z: -ex / length });
    lengths.push(length);
  }

  const inRoadway = (x: number, z: number): boolean =>
    arms.some((arm) => {
      const dx = x - node.x;
      const dz = z - node.z;
      const along = dx * arm.dx + dz * arm.dz;
      if (along <= 0.02) return false;
      const lateral = Math.abs(dz * arm.dx - dx * arm.dz);
      return lateral < arm.halfWidth - 0.02;
    });
  const blockedAt = (x: number, z: number): boolean => inRoadway(x, z);

  const runsOf = (index: number): { s0: number; s1: number }[] => {
    const a = hull[index];
    const b = hull[(index + 1) % count];
    const normal = normals[index];
    const length = lengths[index];
    const steps = Math.min(128, Math.max(2, Math.ceil(length / 0.2)));
    const blocked: boolean[] = [];
    for (let k = 0; k <= steps; k += 1) {
      const s = k / steps;
      const innerX = a.x + (b.x - a.x) * s;
      const innerZ = a.z + (b.z - a.z) * s;
      blocked.push(blockedAt(innerX + normal.x * band * 0.5, innerZ + normal.z * band * 0.5));
    }
    const runs: { s0: number; s1: number }[] = [];
    let start = -1;
    for (let k = 0; k <= steps; k += 1) {
      if (!blocked[k]) {
        if (start < 0) start = k;
        continue;
      }
      if (start >= 0) {
        const s0 = start / steps;
        const s1 = (k - 1) / steps;
        if ((s1 - s0) * length >= 0.35) runs.push({ s0, s1 });
        start = -1;
      }
    }
    if (start >= 0) {
      const s0 = start / steps;
      const s1 = 1;
      if ((s1 - s0) * length >= 0.35) runs.push({ s0, s1 });
    }
    return runs;
  };
  const runsByEdge = hull.map((_p, index) => runsOf(index));

  const lerpPoint = (a: Vec2, b: Vec2, s: number): Vec2 => ({
    x: a.x + (b.x - a.x) * s,
    z: a.z + (b.z - a.z) * s,
  });

  for (let i = 0; i < count; i += 1) {
    const previous = (i - 1 + count) % count;
    const vertex = hull[i];
    const nearPrev = { x: vertex.x + normals[previous].x * band, z: vertex.z + normals[previous].z * band };
    const nearCur = { x: vertex.x + normals[i].x * band, z: vertex.z + normals[i].z * band };
    const far = outer[i];
    if ([vertex, nearPrev, nearCur, far].some((point) => inRoadway(point.x, point.z))) continue;
    const span = Math.hypot(far.x - nearPrev.x, far.z - nearPrev.z);
    const points: ApronVertex[] = [
      { x: vertex.x, z: vertex.z, top: apronTop(vertex.x, vertex.z), u: 0, v: 0 },
      { x: nearPrev.x, z: nearPrev.z, top: apronTop(nearPrev.x, nearPrev.z), u: 1, v: 0 },
      { x: far.x, z: far.z, top: apronTop(far.x, far.z), u: 1, v: span },
      { x: nearCur.x, z: nearCur.z, top: apronTop(nearCur.x, nearCur.z), u: 0, v: span },
    ];
    pushTop(points);
    const ccw = signedArea(points) > 0;
    pushWall(vertex, nearPrev, apronTop(vertex.x, vertex.z), apronTop(nearPrev.x, nearPrev.z), junctionTop(vertex.x, vertex.z), junctionTop(nearPrev.x, nearPrev.z), ccw);
    pushWall(nearPrev, far, apronTop(nearPrev.x, nearPrev.z), apronTop(far.x, far.z), apronBottom(nearPrev.x, nearPrev.z), apronBottom(far.x, far.z), ccw);
    pushWall(far, nearCur, apronTop(far.x, far.z), apronTop(nearCur.x, nearCur.z), apronBottom(far.x, far.z), apronBottom(nearCur.x, nearCur.z), ccw);
    pushWall(nearCur, vertex, apronTop(nearCur.x, nearCur.z), apronTop(vertex.x, vertex.z), junctionTop(nearCur.x, nearCur.z), junctionTop(vertex.x, vertex.z), ccw);
  }
  for (let i = 0; i < count; i += 1) {
    const a = hull[i];
    const b = hull[(i + 1) % count];
    const normal = normals[i];
    runsByEdge[i].forEach(({ s0, s1 }) => {
      const innerA = lerpPoint(a, b, s0);
      const innerB = lerpPoint(a, b, s1);
      const perpOffset = (point: Vec2): Vec2 => ({
        x: point.x + normal.x * band,
        z: point.z + normal.z * band,
      });
      const outerA = perpOffset(innerA);
      const outerB = perpOffset(innerB);
      const span = Math.hypot(innerB.x - innerA.x, innerB.z - innerA.z);
      const points: ApronVertex[] = [
        { x: innerA.x, z: innerA.z, top: apronTop(innerA.x, innerA.z), u: 0, v: 0 },
        { x: innerB.x, z: innerB.z, top: apronTop(innerB.x, innerB.z), u: 0, v: span },
        { x: outerB.x, z: outerB.z, top: apronTop(outerB.x, outerB.z), u: 1, v: span },
        { x: outerA.x, z: outerA.z, top: apronTop(outerA.x, outerA.z), u: 1, v: 0 },
      ];
      pushTop(points);
      const ccw = signedArea(points) > 0;
      pushWall(innerA, innerB, apronTop(innerA.x, innerA.z), apronTop(innerB.x, innerB.z), junctionTop(innerA.x, innerA.z), junctionTop(innerB.x, innerB.z), ccw);
      pushWall(innerB, outerB, apronTop(innerB.x, innerB.z), apronTop(outerB.x, outerB.z), apronBottom(innerB.x, innerB.z), apronBottom(outerB.x, outerB.z), ccw);
      pushWall(outerB, outerA, apronTop(outerB.x, outerB.z), apronTop(outerA.x, outerA.z), apronBottom(outerB.x, outerB.z), apronBottom(outerA.x, outerA.z), ccw);
      pushWall(outerA, innerA, apronTop(outerA.x, outerA.z), apronTop(innerA.x, innerA.z), apronBottom(outerA.x, outerA.z), apronBottom(innerA.x, innerA.z), ccw);
    });
  }
  if (topIndices.length === 0) return null;
  const top = new THREE.BufferGeometry();
  top.setAttribute('position', new THREE.Float32BufferAttribute(topPositions, 3));
  top.setAttribute('uv', new THREE.Float32BufferAttribute(topUvs, 2));
  top.setIndex(topIndices);
  top.computeVertexNormals();
  const wall = new THREE.BufferGeometry();
  wall.setAttribute('position', new THREE.Float32BufferAttribute(wallPositions, 3));
  wall.setAttribute('uv', new THREE.Float32BufferAttribute(wallUvs, 2));
  wall.setIndex(wallIndices);
  wall.computeVertexNormals();
  return { top, wall };
}

function angleDelta(a: number, b: number): number {
  const delta = Math.abs(a - b) % (Math.PI * 2);
  return delta > Math.PI ? Math.PI * 2 - delta : delta;
}

function isStraightThrough(arms: RoadArm[]): boolean {
  if (arms.length !== 2) return false;
  const a = Math.atan2(arms[0].dz, arms[0].dx);
  const b = Math.atan2(arms[1].dz, arms[1].dx);
  return Math.abs(Math.PI - angleDelta(a, b)) < JUNCTION_STRAIGHT_TOLERANCE;
}

function pathLength(samples: PathPoint[]): number {
  let total = 0;
  for (let i = 1; i < samples.length; i += 1) {
    total += Math.hypot(samples[i].x - samples[i - 1].x, samples[i].z - samples[i - 1].z);
  }
  return total;
}

function polylineLengthOf(frames: PathFrame[]): number {
  let total = 0;
  for (let i = 1; i < frames.length; i += 1) {
    total += Math.hypot(frames[i].x - frames[i - 1].x, frames[i].z - frames[i - 1].z);
  }
  return total;
}

function frameAtDistance(frames: PathFrame[], distance: number): PathFrame | null {
  if (frames.length < 2 || distance < 0) return null;
  let travelled = 0;
  for (let i = 1; i < frames.length; i += 1) {
    const a = frames[i - 1];
    const b = frames[i];
    const span = Math.hypot(b.x - a.x, b.z - a.z);
    if (span <= 1e-6) continue;
    if (travelled + span >= distance) {
      const t = (distance - travelled) / span;
      const nx = a.nx + (b.nx - a.nx) * t;
      const nz = a.nz + (b.nz - a.nz) * t;
      const length = Math.hypot(nx, nz) || 1;
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: a.z + (b.z - a.z) * t,
        nx: nx / length,
        nz: nz / length,
      };
    }
    travelled += span;
  }
  return null;
}

/** 按首尾里程裁剪采样点列（路口 / 关节处截断）。 */
function trimPath(samples: PathPoint[], startTrim: number, endTrim: number): PathPoint[] {
  if (samples.length < 2) return samples;
  if (startTrim <= 0.01 && endTrim <= 0.01) return samples;
  const cumulative = [0];
  for (let i = 1; i < samples.length; i += 1) {
    cumulative.push(
      cumulative[i - 1] + Math.hypot(samples[i].x - samples[i - 1].x, samples[i].z - samples[i - 1].z),
    );
  }
  const total = cumulative[cumulative.length - 1];
  const from = Math.max(0, Math.min(startTrim, total - 0.6));
  const to = Math.min(total, Math.max(from + 0.6, total - endTrim));
  if (to - from < 0.6) return [];
  const at = (distance: number): PathPoint => {
    let index = 0;
    while (index < cumulative.length - 2 && cumulative[index + 1] < distance) index += 1;
    const a = samples[index];
    const b = samples[Math.min(samples.length - 1, index + 1)];
    const span = cumulative[index + 1] - cumulative[index] || 1;
    const t = Math.max(0, Math.min(1, (distance - cumulative[index]) / span));
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t,
    };
  };
  const result: PathPoint[] = [at(from)];
  samples.forEach((point, index) => {
    if (index === 0) return;
    if (cumulative[index] > from + 1e-4 && cumulative[index] < to - 1e-4) result.push(point);
  });
  result.push(at(to));
  return result;
}

/** 混凝土人行道接入沥青路时的竖向台阶侧壁。 */
function buildStepWall(
  node: RoadNetworkNode,
  arm: RoadArm,
  distance: number,
  bottomLevel: number,
  sampleHeight: HeightSampler | null,
): THREE.BufferGeometry | null {
  const nx = -arm.dz;
  const nz = arm.dx;
  const cx = node.x + arm.dx * distance;
  const cz = node.z + arm.dz * distance;
  const half = arm.halfWidth;
  const a = { x: cx + nx * half, z: cz + nz * half };
  const b = { x: cx - nx * half, z: cz - nz * half };
  const terrain = (x: number, z: number): number => (sampleHeight ? sampleHeight(x, z) : node.y);
  const topA = terrain(a.x, a.z) + arm.profile.topHeight + arm.profile.lift;
  const topB = terrain(b.x, b.z) + arm.profile.topHeight + arm.profile.lift;
  const bottomA = terrain(a.x, a.z) + bottomLevel;
  const bottomB = terrain(b.x, b.z) + bottomLevel;
  if (topA - bottomA < 0.01 && topB - bottomB < 0.01) return null;
  const positions = [a.x, topA, a.z, b.x, topB, b.z, a.x, bottomA, a.z, b.x, bottomB, b.z];
  const uvs = [0, 1, 1, 1, 0, 0, 1, 0];
  const indices = [0, 1, 2, 1, 3, 2];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** 沿臂方向路口凸包的最大延伸距离。 */
function junctionReach(node: RoadNetworkNode, arm: RoadArm, hull: Vec2[]): number {
  const reach = hull.reduce(
    (maxValue, point) =>
      Math.max(maxValue, (point.x - node.x) * arm.dx + (point.z - node.z) * arm.dz),
    arm.halfWidth,
  );
  return Math.max(arm.halfWidth, reach);
}

/** 臂中心线与路口凸包的交点里程（用于斑马线 / 停止线定位）。 */
function junctionEdgeDistance(node: RoadNetworkNode, arm: RoadArm, hull: Vec2[]): number {
  let distance = Number.POSITIVE_INFINITY;
  for (let i = 0; i < hull.length; i += 1) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const denominator = arm.dx * ez - arm.dz * ex;
    if (Math.abs(denominator) < 1e-6) continue;
    const ax = a.x - node.x;
    const az = a.z - node.z;
    const along = (ax * ez - az * ex) / denominator;
    const edge = (ax * arm.dz - az * arm.dx) / denominator;
    if (edge < 0 || edge > 1) continue;
    if (along > 0.05) distance = Math.min(distance, along);
  }
  if (!Number.isFinite(distance)) return junctionReach(node, arm, hull);
  return distance;
}

/** 路口斑马线（沥青臂上、靠近路口一侧）。 */
function buildCrosswalk(
  node: RoadNetworkNode,
  arm: RoadArm,
  hull: Vec2[],
  sampleHeight: HeightSampler | null,
): THREE.BufferGeometry | null {
  const start = junctionEdgeDistance(node, arm, hull) + CROSSWALK_GAP;
  const end = start + CROSSWALK_LENGTH;
  if (end + 0.6 > arm.length) return null;
  const curb = Math.min(Math.max(0.02, arm.profile.curbWidth), arm.halfWidth * 0.45);
  const paved = (arm.halfWidth - curb) * 2;
  const count = Math.max(2, Math.round(paved / ZEBRA_PERIOD / 2) * 2);
  const span = count * ZEBRA_PERIOD;
  if (span < 1.2) return null;
  const nx = -arm.dz;
  const nz = arm.dx;
  const terrain = (x: number, z: number): number => (sampleHeight ? sampleHeight(x, z) : node.y);
  const half = span / 2;
  const corners = [
    { x: node.x + arm.dx * start + nx * -half, z: node.z + arm.dz * start + nz * -half },
    { x: node.x + arm.dx * start + nx * half, z: node.z + arm.dz * start + nz * half },
    { x: node.x + arm.dx * end + nx * half, z: node.z + arm.dz * end + nz * half },
    { x: node.x + arm.dx * end + nx * -half, z: node.z + arm.dz * end + nz * -half },
  ];
  const positions: number[] = [];
  const uvs: number[] = [];
  corners.forEach((corner, index) => {
    positions.push(
      corner.x,
      terrain(corner.x, corner.z) + arm.profile.topHeight + arm.profile.lift + CROSSWALK_LIFT,
      corner.z,
    );
    uvs.push(index === 1 || index === 2 ? half : -half, index >= 2 ? CROSSWALK_LENGTH : 0);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const normals: number[] = [];
  for (let i = 0; i < positions.length / 3; i += 1) normals.push(0, 1, 0);
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return geometry;
}

/** 停止线（斑马线之后的白实线）。 */
function buildStopLine(
  node: RoadNetworkNode,
  arm: RoadArm,
  sampleHeight: HeightSampler | null,
  offset: number,
): THREE.BufferGeometry | null {
  const start = arm.halfWidth + offset;
  const end = start + STOP_LINE_WIDTH;
  if (end + 0.4 > arm.length) return null;
  const span = arm.halfWidth * 2 - 1;
  if (span < 1) return null;
  const nx = -arm.dz;
  const nz = arm.dx;
  const terrain = (x: number, z: number): number => (sampleHeight ? sampleHeight(x, z) : node.y);
  const half = span / 2;
  const corners = [
    { x: node.x + arm.dx * start + nx * half, z: node.z + arm.dz * start + nz * half },
    { x: node.x + arm.dx * start - nx * half, z: node.z + arm.dz * start - nz * half },
    { x: node.x + arm.dx * end - nx * half, z: node.z + arm.dz * end - nz * half },
    { x: node.x + arm.dx * end + nx * half, z: node.z + arm.dz * end + nz * half },
  ];
  const positions: number[] = [];
  const uvs: number[] = [];
  corners.forEach((corner, index) => {
    positions.push(
      corner.x,
      terrain(corner.x, corner.z) + arm.profile.topHeight + arm.profile.lift + CROSSWALK_LIFT,
      corner.z,
    );
    uvs.push(index === 1 || index === 2 ? 1 : 0, index >= 2 ? 1 : 0);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const normals: number[] = [];
  for (let i = 0; i < positions.length / 3; i += 1) normals.push(0, 1, 0);
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return geometry;
}

/** 合并路口各部件几何，并按材质槽位重建分组。 */
function mergeJunctionParts(parts: JunctionPart[]): THREE.BufferGeometry | null {
  if (parts.length === 0) return null;
  if (parts.length === 1) {
    const single = parts[0].geometry;
    if (single.groups.length === 0) {
      const total = single.index ? single.index.count : single.attributes.position.count;
      single.addGroup(0, total, parts[0].materialIndex);
    }
    return single;
  }
  const merged = mergeGeometries(
    parts.map((part) => part.geometry),
    true,
  );
  if (!merged) return null;
  merged.groups.forEach((group, index) => {
    group.materialIndex = parts[index].materialIndex;
  });
  return merged;
}

/** 路网整体重建主入口：节点 + 边 + 路口 + 路灯一次性生成。 */
export function buildRoadNetworkObject(options: RoadNetworkBuildOptions): THREE.Group {
  const network = options.network;
  const sampleHeight = options.sampleHeight ?? null;
  const nodeIndex = new Map(network.nodes.map((node) => [node.id, node]));
  const materialCache = new Map<string, THREE.Material[]>();
  const materialsFor = (profile: RoadProfile): THREE.Material[] => {
    const key = `${profile.style}|${profile.surface}|${profile.width}|${profile.lanes}|${profile.topHeight}|${profile.curbWidth}|${profile.sidewalk ? profile.sidewalk.width : 0}`;
    const cached = materialCache.get(key);
    if (cached) return cached;
    const list = roadMaterialSlots(profile).map((slot) => {
      if (slot === 'curb') return createCurbMaterial();
      if (slot === 'concrete') {
        return createConcreteMaterial({ color: options.color, roughness: options.roughness });
      }
      return createAsphaltMaterial({
        color: options.color,
        // 车道线按实际铺装宽度（已扣除路缘石）分布，避免与路缘石错位
        width: roadSurfaceWidth(profile),
        lanes: profile.lanes,
        roughness: options.roughness,
        metalness: options.metalness,
      });
    });
    materialCache.set(key, list);
    return list;
  };

  const edges: RoadEdge[] = [];
  const armsByNode = new Map<string, RoadArm[]>();
  const pushArm = (nodeId: string, arm: RoadArm): void => {
    const list = armsByNode.get(nodeId);
    if (list) list.push(arm);
    else armsByNode.set(nodeId, [arm]);
  };
  const unitDirection = (from: PathPoint, to: PathPoint): Vec2 => {
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const length = Math.hypot(dx, dz) || 1;
    return { x: dx / length, z: dz / length };
  };

  network.segments.forEach((segment) => {
    const from = nodeIndex.get(segment.from);
    const to = nodeIndex.get(segment.to);
    const points = roadSegmentPoints(network, segment);
    if (!from || !to || !points || points.length < 2) return;
    const profile = edgeProfile(network, segment, options);
    const mode = segment.controls && segment.controls.length > 0 ? 'curve' : 'line';
    const samples = buildPathSamples(points, mode, SAMPLE_SPACING, sampleHeight, 0);
    if (samples.length < 2) return;
    const length = pathLength(samples);
    if (length < ROAD_MIN_LENGTH) return;
    const edgeIndex = edges.length;
    edges.push({ segment, profile, samples, length });
    const head = unitDirection(samples[0], samples[1]);
    const tail = unitDirection(samples[samples.length - 1], samples[samples.length - 2]);
    const halfWidth = profile.width / 2;
    pushArm(from.id, { dx: head.x, dz: head.z, halfWidth, length, profile, edgeIndex, at: 'from' });
    pushArm(to.id, { dx: tail.x, dz: tail.z, halfWidth, length, profile, edgeIndex, at: 'to' });
  });

  const junctions = new Map<string, RoadArm[]>();
  armsByNode.forEach((arms, nodeId) => {
    if (arms.length < 2 || isStraightThrough(arms)) return;
    junctions.set(nodeId, arms);
  });

  const mergePlans = new Map<string, MergePlan>();
  armsByNode.forEach((arms, nodeId) => {
    if (arms.length !== 2) return;
    const [a, b] = arms as [RoadArm, RoadArm];
    if (!sameProfile(a.profile, b.profile)) return;
    const phi = angleDelta(Math.atan2(a.dz, a.dx), Math.atan2(b.dz, b.dx));
    if (Math.PI - phi > JOIN_MAX_DEFLECTION) return;
    const info = joinInfo(
      phi,
      Math.min(a.halfWidth, b.halfWidth),
      Math.min(armFootprint(a), armFootprint(b)),
      a.length,
      b.length,
    );
    if (!info) return;
    mergePlans.set(nodeId, { arms: [a, b], info });
    junctions.delete(nodeId);
  });

  const computeTrims = (): { trims: Map<string, number>; bands: Map<string, number> } => {
    const trims = new Map<string, number>();
    const bands = new Map<string, number>();
    junctions.forEach((arms, nodeId) => {
      if (!junctionHasFace(arms)) return;
      const node = nodeIndex.get(nodeId);
      if (!node) return;
      const hull = junctionHull(node, arms);
      if (!hull) return;
      arms.forEach((arm) => {
        const limit = edges[arm.edgeIndex].length * 0.45;
        const edge = Math.min(junctionEdgeDistance(node, arm, hull), limit);
        const trim =
          arm.profile.surface === 'concrete'
            ? edge
            : Math.min(arm.halfWidth * ROAD_TRIM_RATIO, limit, edge);
        trims.set(endKey(arm.edgeIndex, arm.at), trim);
        if (arm.profile.sidewalk) bands.set(endKey(arm.edgeIndex, arm.at), edge);
      });
    });
    mergePlans.forEach((plan) => {
      plan.arms.forEach((arm) => {
        trims.set(endKey(arm.edgeIndex, arm.at), plan.info.tangent);
      });
    });
    return { trims, bands };
  };

  let { trims, bands } = computeTrims();
  let relaxed = true;
  while (relaxed) {
    relaxed = false;
    edges.forEach((edge, index) => {
      if (relaxed) return;
      const head = trims.get(endKey(index, 'from')) ?? 0;
      const tail = trims.get(endKey(index, 'to')) ?? 0;
      if (head + tail <= edge.length - 0.6) return;
      let target: string | null = null;
      let worst = 0;
      [edge.segment.from, edge.segment.to].forEach((nodeId) => {
        const plan = mergePlans.get(nodeId);
        if (!plan || plan.info.tangent <= worst) return;
        target = nodeId;
        worst = plan.info.tangent;
      });
      if (!target) return;
      const arms = armsByNode.get(target);
      mergePlans.delete(target);
      if (arms) junctions.set(target, arms);
      ({ trims, bands } = computeTrims());
      relaxed = true;
    });
  }

  const bandTrimFor = (edgeIndex: number, at: 'from' | 'to'): number =>
    bands.get(endKey(edgeIndex, at)) ?? 0;

  const group = new THREE.Group();
  group.name = 'road-network';
  const lightPlacements: THREE.Matrix4[] = [];

  const partner = new Map<string, { key: string; nodeId: string }>();
  mergePlans.forEach((plan, nodeId) => {
    const keyA = endKey(plan.arms[0].edgeIndex, plan.arms[0].at);
    const keyB = endKey(plan.arms[1].edgeIndex, plan.arms[1].at);
    partner.set(keyA, { key: keyB, nodeId });
    partner.set(keyB, { key: keyA, nodeId });
  });

  interface ChainStep {
    edgeIndex: number;
    forward: boolean;
  }
  const visited = new Set<number>();
  const walkChain = (startEdge: number, startAt: 'from' | 'to'): ChainStep[] => {
    const steps: ChainStep[] = [];
    let edgeIndex = startEdge;
    let enteredAt: 'from' | 'to' = startAt;
    while (!visited.has(edgeIndex)) {
      visited.add(edgeIndex);
      const forward = enteredAt === 'from';
      steps.push({ edgeIndex, forward });
      const link = partner.get(endKey(edgeIndex, forward ? 'to' : 'from'));
      if (!link) break;
      const separator = link.key.indexOf(':');
      edgeIndex = Number(link.key.slice(0, separator));
      enteredAt = link.key.slice(separator + 1) as 'from' | 'to';
    }
    return steps;
  };

  const chains: ChainStep[][] = [];
  edges.forEach((_edge, index) => {
    if (visited.has(index)) return;
    const headLinked = partner.has(endKey(index, 'from'));
    const tailLinked = partner.has(endKey(index, 'to'));
    if (headLinked && tailLinked) return;
    chains.push(walkChain(index, headLinked ? 'to' : 'from'));
  });
  edges.forEach((_edge, index) => {
    if (visited.has(index)) return;
    chains.push(walkChain(index, 'from'));
  });

  const chainPath = (steps: ChainStep[]): PathPoint[] => {
    const path: PathPoint[] = [];
    const append = (points: PathPoint[]): void => {
      points.forEach((point) => {
        const last = path[path.length - 1];
        if (last && Math.abs(last.x - point.x) < 1e-4 && Math.abs(last.z - point.z) < 1e-4) {
          return;
        }
        path.push(point);
      });
    };
    steps.forEach((step, index) => {
      const edge = edges[step.edgeIndex];
      const ordered = step.forward ? edge.samples : edge.samples.slice().reverse();
      const headAt: 'from' | 'to' = step.forward ? 'from' : 'to';
      const tailAt: 'from' | 'to' = step.forward ? 'to' : 'from';
      const headTrim = trims.get(endKey(step.edgeIndex, headAt)) ?? 0;
      const tailTrim = trims.get(endKey(step.edgeIndex, tailAt)) ?? 0;
      const trimmed = trimPath(ordered, headTrim, tailTrim);
      if (trimmed.length < 2) return;
      if (index > 0) {
        const previous = steps[index - 1];
        const link = partner.get(endKey(previous.edgeIndex, previous.forward ? 'to' : 'from'));
        const plan = link ? mergePlans.get(link.nodeId) : undefined;
        const node = link ? nodeIndex.get(link.nodeId) : undefined;
        const from = path[path.length - 1];
        if (plan && node && from) {
          append(joinArc(node, from, trimmed[0], plan.info.radius, sampleHeight));
        }
      }
      append(trimmed);
    });
    const firstStep = steps[0];
    const lastStep = steps[steps.length - 1];
    const closing = partner.get(
      endKey(lastStep.edgeIndex, lastStep.forward ? 'to' : 'from'),
    );
    if (
      closing &&
      closing.key === endKey(firstStep.edgeIndex, firstStep.forward ? 'from' : 'to')
    ) {
      const plan = mergePlans.get(closing.nodeId);
      const node = nodeIndex.get(closing.nodeId);
      const from = path[path.length - 1];
      if (plan && node && from) {
        const arc = joinArc(node, from, path[0], plan.info.radius, sampleHeight);
        append(arc.slice(0, Math.max(0, arc.length - 1)));
      }
    }
    return path;
  };

  const placeStreetlights = (
    frames: PathFrame[],
    profile: RoadProfile,
    trimStart: number,
    trimEnd: number,
  ): void => {
    const sidewalk = profile.sidewalk;
    if (!sidewalk || sidewalk.lightSpacing <= 0 || frames.length < 2) return;
    const spacing = Math.max(4, sidewalk.lightSpacing);
    const half = profile.width / 2;
    const offset = half + Math.max(0.4, sidewalk.width * 0.6);
    const topY = (frame: PathFrame, lateral: number): number => {
      const x = frame.x + frame.nx * lateral;
      const z = frame.z + frame.nz * lateral;
      const ground = sampleHeight ? sampleHeight(x, z) : frame.y;
      return ground + profile.topHeight + profile.lift + sidewalk.height;
    };
    const total = polylineLengthOf(frames);
    const from = Math.min(total, Math.max(0, trimStart) + spacing * 0.5);
    const to = Math.max(from, total - Math.max(0, trimEnd));
    const matrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const scale = new THREE.Vector3(1, 1, 1);
    const position = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    for (let station = from; station <= to; station += spacing) {
      const frame = frameAtDistance(frames, station);
      if (!frame) continue;
      [-1, 1].forEach((side) => {
        const lateral = offset * side;
        const x = frame.x + frame.nx * lateral;
        const z = frame.z + frame.nz * lateral;
        const armX = -frame.nx * side;
        const armZ = -frame.nz * side;
        quaternion.setFromAxisAngle(up, Math.atan2(armX, armZ));
        position.set(x, topY(frame, lateral), z);
        matrix.compose(position, quaternion, scale);
        lightPlacements.push(matrix.clone());
      });
    }
  };

  chains.forEach((steps) => {
    const path = chainPath(steps);
    if (path.length < 2) return;
    const first = edges[steps[0].edgeIndex];
    const frames = pathFrames(path);
    const firstStep = steps[0];
    const lastStep = steps[steps.length - 1];
    const headKey = endKey(firstStep.edgeIndex, firstStep.forward ? 'from' : 'to');
    const tailKey = endKey(lastStep.edgeIndex, lastStep.forward ? 'to' : 'from');
    const headSurface = trims.get(headKey) ?? 0;
    const tailSurface = trims.get(tailKey) ?? 0;
    const headBand = Math.max(
      0,
      bandTrimFor(firstStep.edgeIndex, firstStep.forward ? 'from' : 'to') - headSurface,
    );
    const tailBand = Math.max(
      0,
      bandTrimFor(lastStep.edgeIndex, lastStep.forward ? 'to' : 'from') - tailSurface,
    );
    const geometry = buildEdgeGeometry(frames, first.profile, sampleHeight, undefined, {
      start: headBand,
      end: tailBand,
    });
    const mesh = new THREE.Mesh(geometry, materialsFor(first.profile));
    mesh.name =
      steps.length > 1 ? `road-chain-${first.segment.id}` : `road-edge-${first.segment.id}`;
    mesh.userData.__noCastShadow = true;
    group.add(mesh);
    placeStreetlights(frames, first.profile, headBand, tailBand);
  });

  junctions.forEach((arms, nodeId) => {
    const node = nodeIndex.get(nodeId);
    if (!node) return;
    const level = Math.min(...arms.map((arm) => arm.profile.topHeight + arm.profile.lift));
    const junction = buildJunctionGeometry(node, arms, sampleHeight, level);
    if (!junction) return;
    const parts: JunctionPart[] = [{ geometry: junction.geometry, materialIndex: 0 }];
    const bandProfiles = arms
      .map((arm) => arm.profile.sidewalk)
      .filter((band): band is NonNullable<RoadProfile['sidewalk']> => band !== null);
    const apronProfile: ApronProfile | null =
      bandProfiles.length > 0
        ? {
            width: Math.max(...bandProfiles.map((band) => band.width)),
            height: Math.max(...bandProfiles.map((band) => band.height)),
            thickness: Math.max(...bandProfiles.map((band) => band.thickness)),
          }
        : null;
    const apron = apronProfile
      ? buildJunctionApron(
          node,
          junction.hull,
          arms,
          apronProfile,
          sampleHeight,
          level,
          (arm) =>
            arm.profile.sidewalk
              ? bands.get(endKey(arm.edgeIndex, arm.at)) ?? Number.POSITIVE_INFINITY
              : Number.POSITIVE_INFINITY,
        )
      : null;
    const asphaltArms = arms.filter((arm) => arm.profile.surface === 'asphalt');
    const concreteArms = arms.filter((arm) => arm.profile.surface === 'concrete');
    const zebraArms = arms.length >= 3 ? asphaltArms : [];
    const zebraSlot = zebraArms.length > 0 ? 3 : -1;
    const apronSlot = apron ? (zebraSlot >= 0 ? 4 : 3) : -1;
    if (apron) {
      parts.push({ geometry: apron.top, materialIndex: apronSlot });
      parts.push({ geometry: apron.wall, materialIndex: 1 });
    }
    if (asphaltArms.length > 0 && concreteArms.length > 0) {
      const roadLevel = Math.min(
        ...asphaltArms.map((arm) => arm.profile.topHeight + arm.profile.lift),
      );
      concreteArms.forEach((arm) => {
        const wallDistance = trims.get(endKey(arm.edgeIndex, arm.at)) ?? 0;
        const wall = buildStepWall(node, arm, wallDistance, roadLevel, sampleHeight);
        if (wall) parts.push({ geometry: wall, materialIndex: 1 });
      });
    }
    const hasZebra = zebraArms.length > 0;
    zebraArms.forEach((arm) => {
      const zebra = buildCrosswalk(node, arm, junction.hull, sampleHeight);
      if (zebra) parts.push({ geometry: zebra, materialIndex: zebraSlot });
    });
    asphaltArms.forEach((arm) => {
      const stopOffset = hasZebra
        ? junctionEdgeDistance(node, arm, junction.hull) -
          arm.halfWidth +
          CROSSWALK_GAP +
          CROSSWALK_LENGTH +
          STOP_LINE_GAP
        : 0.35;
      const stop = buildStopLine(node, arm, sampleHeight, stopOffset);
      if (stop) parts.push({ geometry: stop, materialIndex: 2 });
    });
    const geometry = mergeJunctionParts(parts);
    if (!geometry) return;
    const junctionMaterial =
      asphaltArms.length === 0
        ? createConcreteMaterial({ color: options.color, roughness: options.roughness })
        : createJunctionMaterial({
            color: options.color,
            roughness: options.roughness,
            metalness: options.metalness,
          });
    const materials: THREE.Material[] = [
      junctionMaterial,
      createCurbMaterial(),
      createCrosswalkMaterial(),
    ];
    if (hasZebra) {
      materials.push(createZebraMaterial({ period: ZEBRA_PERIOD, duty: ZEBRA_DUTY }));
    }
    if (apron) {
      materials.push(
        createConcreteMaterial({ color: options.color, roughness: options.roughness }),
      );
    }
    junctionMaterial.polygonOffset = true;
    junctionMaterial.polygonOffsetFactor = -2;
    junctionMaterial.polygonOffsetUnits = -2;
    const mesh = new THREE.Mesh(geometry, materials);
    mesh.name = `road-junction-${nodeId}`;
    mesh.userData.__noCastShadow = true;
    group.add(mesh);
  });

  if (lightPlacements.length > 0) {
    const generator = new StreetlightGenerator({ height: 9, reach: 2.4, radius: 0.1 });
    const lights = generator.build(lightPlacements);
    const lightMaterials = Array.isArray(lights.material) ? lights.material : [lights.material];
    lightMaterials.forEach((material) => {
      material.userData.__owned = true;
    });
    lights.name = 'road-streetlights';
    lights.userData.__noCastShadow = true;
    group.add(lights);
  }
  return group;
}