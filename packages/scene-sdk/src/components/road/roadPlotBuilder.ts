/**
 * 道路剖面扫掠器（RoadProfile Builder）。
 *
 * 公路与人行道不再是两套隔离的组件：统一路网的每条边线按 `RoadProfile`
 * 读取对应剖面，由同一套剖面扫掠器生成带状几何体（顶面 + 路缘石 + 侧壁），
 * 材质全部走程序化 TSL（沥青车道线 / 混凝土伸缩缝 / 路缘石颗粒噪点），
 * 无贴图依赖。
 *
 * 本模块同时供两处复用：
 * - `ResourceCatalog.buildObject`：资源库道路 config 的逐段构建（roadPlotBuilder）。
 * - `roadNetworkGeometry`：场景路网模型（节点 + 边 + 路口）的整体重建。
 */
import * as THREE from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  color,
  float,
  fract,
  fwidth,
  mix,
  mx_fractal_noise_float,
  mx_noise_float,
  positionWorld,
  smoothstep,
  step,
  uv,
} from 'three/tsl';
import { roadProfileFromConfig } from '@scene/shared';
import type {
  PlotDrawMode,
  RoadProfile,
  RoadProfileConfigLike,
  RoadSurfaceKind,
  Vec2,
} from '@scene/shared';
import { sampleCatmullRom } from '../utils/plotting';

/** 地形高度采样器：给定世界 xz 返回地表高程（米）。 */
export type HeightSampler = (x: number, z: number) => number;

/** 带高程的路径采样点。 */
interface PathPoint {
  x: number;
  y: number;
  z: number;
}

/** 路径帧：采样点 + 指向右侧的切向法线（nx/nz）。 */
export interface PathFrame extends PathPoint {
  nx: number;
  nz: number;
}

/** 资源库逐段构建道路的入参。 */
export interface RoadPlotBuildOptions {
  /** 资源 config：roadStyle + profile 覆盖决定剖面。 */
  config: RoadProfileConfigLike;
  /** 绘制点列（起点 + 控制点 + 终点）。 */
  points: Vec2[];
  /** 直线 / 曲线绘制模式。 */
  drawMode?: PlotDrawMode;
  /** 地形高度采样（不提供时按 0 高程铺装）。 */
  sampleHeight?: HeightSampler | null;
  /** 起点焊接外延量（米），与相邻路段共享节点时外延避免缺口。 */
  jointStart?: number;
  /** 终点焊接外延量（米）。 */
  jointEnd?: number;
  color?: string;
  roughness?: number;
  metalness?: number;
}

/** 铺装材质槽位：按剖面铺装类型拆分几何分组。 */
export type RoadMaterialSlot = 'asphalt' | 'concrete' | 'curb';

function distanceOf(a: { x: number; z: number }, b: { x: number; z: number }): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

/** 按固定间距沿折线重采样。 */
function resample(points: Vec2[], spacing: number): Vec2[] {
  if (points.length < 2) return points.slice();
  const cumulative = [0];
  for (let i = 1; i < points.length; i += 1) {
    cumulative.push(cumulative[i - 1] + distanceOf(points[i - 1], points[i]));
  }
  const length = cumulative[cumulative.length - 1];
  if (length < 1e-6) return [points[0], points[points.length - 1]];
  const count = Math.max(1, Math.ceil(length / spacing));
  const result: Vec2[] = [];
  let segment = 0;
  for (let i = 0; i <= count; i += 1) {
    const target = (length * i) / count;
    while (segment < cumulative.length - 2 && cumulative[segment + 1] < target) segment += 1;
    const a = points[segment];
    const b = points[segment + 1];
    const span = cumulative[segment + 1] - cumulative[segment] || 1;
    const t = (target - cumulative[segment]) / span;
    result.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
  }
  return result;
}

/** 高度平滑：5 点加权平均消除地形采样毛刺。 */
function smoothHeights(heights: number[]): number[] {
  if (heights.length < 3) return heights.slice();
  const kernel = [1, 2, 3, 2, 1];
  const radius = 2;
  return heights.map((_, index) => {
    let sum = 0;
    let weight = 0;
    for (let k = -radius; k <= radius; k += 1) {
      const sampleIndex = Math.max(0, Math.min(heights.length - 1, index + k));
      const w = kernel[k + radius];
      sum += heights[sampleIndex] * w;
      weight += w;
    }
    return sum / weight;
  });
}

/** 二次贝塞尔采样：三点成段，中间点为控制点。 */
function sampleQuadraticBezier(
  start: Vec2,
  control: Vec2,
  end: Vec2,
  density = 48,
): Vec2[] {
  const result: Vec2[] = [];
  for (let i = 0; i <= density; i += 1) {
    const t = i / density;
    const mt = 1 - t;
    result.push({
      x: mt * mt * start.x + 2 * mt * t * control.x + t * t * end.x,
      z: mt * mt * start.z + 2 * mt * t * control.z + t * t * end.z,
    });
  }
  return result;
}

/** 把绘制点列转换成等间距采样路径，并采样地形高程（含平滑与抬升）。 */
export function buildPathSamples(
  points: Vec2[],
  mode: 'line' | 'curve',
  spacing: number,
  sampleHeight: HeightSampler | null,
  lift = 0,
): PathPoint[] {
  if (points.length < 2) return [];
  const dense =
    mode === 'curve' && points.length === 3
      ? sampleQuadraticBezier(points[0], points[1], points[2])
      : mode === 'curve' && points.length >= 4
        ? sampleCatmullRom(points, 10)
        : points;
  const sampled = resample(dense, Math.max(0.4, spacing));
  const heights = sampled.map((p) => (sampleHeight ? sampleHeight(p.x, p.z) : 0) + lift);
  const smoothed = smoothHeights(heights);
  return sampled.map((p, index) => ({ x: p.x, y: smoothed[index], z: p.z }));
}

interface ProfileMetrics {
  width: number;
  half: number;
  curb: number;
  inner: number;
}

function profileMetrics(profile: RoadProfile): ProfileMetrics {
  const width = Math.max(1, profile.width);
  const half = width / 2;
  const curb = profile.curbWidth > 0 ? Math.min(Math.max(0.02, profile.curbWidth), half * 0.45) : 0;
  return { width, half, curb, inner: half - curb };
}

/** 实际铺装宽度（扣除路缘石），车道线按此分布避免错位。 */
export function roadSurfaceWidth(profile: RoadProfile): number {
  return profileMetrics(profile).inner * 2;
}

/** 依据剖面确定材质槽位（沥青 / 混凝土 / 路缘石）。 */
export function roadMaterialSlots(profile: RoadProfile): RoadMaterialSlot[] {
  const hasSidewalk = profile.sidewalk !== null && profile.sidewalk.width > 0.2;
  const slots: RoadMaterialSlot[] = [profile.surface === 'concrete' ? 'concrete' : 'asphalt'];
  if (hasSidewalk && slots[0] !== 'concrete') slots.push('concrete');
  if (profile.curbWidth > 0 || hasSidewalk) slots.push('curb');
  return slots;
}

/** 焊接外延：首尾沿切线方向延长一段，覆盖相邻路段的转角缺口。 */
function extendFrames(
  frames: PathFrame[],
  joint: { start?: number; end?: number } | undefined,
  sampleHeight: HeightSampler | null,
): PathFrame[] {
  if (!joint || frames.length < 2) return frames;
  const startExtension = Math.max(0, joint.start ?? 0);
  const endExtension = Math.max(0, joint.end ?? 0);
  if (startExtension <= 0.01 && endExtension <= 0.01) return frames;
  const result = frames.slice();
  const offsetFrame = (from: PathFrame, toward: PathFrame, distance: number): PathFrame => {
    const dx = from.x - toward.x;
    const dz = from.z - toward.z;
    const length = Math.hypot(dx, dz) || 1;
    const x = from.x + (dx / length) * distance;
    const z = from.z + (dz / length) * distance;
    const y = sampleHeight ? sampleHeight(x, z) : from.y;
    return { x, y, z, nx: from.nx, nz: from.nz };
  };
  if (startExtension > 0.01) {
    result.unshift(offsetFrame(frames[0], frames[1], startExtension));
  }
  if (endExtension > 0.01) {
    const tail = frames[frames.length - 1];
    const prev = frames[frames.length - 2];
    result.push(offsetFrame(tail, prev, endExtension));
  }
  return result;
}

/** 由采样点生成路径帧（含指向右侧的法线）。 */
export function pathFrames(points: PathPoint[]): PathFrame[] {
  return points.map((point, index) => {
    const before = points[Math.max(0, index - 1)];
    const after = points[Math.min(points.length - 1, index + 1)];
    const dx = after.x - before.x;
    const dz = after.z - before.z;
    const length = Math.hypot(dx, dz) || 1;
    return { ...point, nx: -dz / length, nz: dx / length };
  });
}

interface BufferBank {
  positions: number[];
  uvs: number[];
  indices: number[];
}

function createBuffers(): BufferBank {
  return { positions: [], uvs: [], indices: [] };
}

function pushVertex(
  buffers: BufferBank,
  x: number,
  y: number,
  z: number,
  u: number,
  v: number,
): number {
  buffers.positions.push(x, y, z);
  buffers.uvs.push(u, v);
  return buffers.positions.length / 3 - 1;
}

interface RibbonOptions {
  sampleHeight?: HeightSampler | null;
  leftY?: (frame: PathFrame) => number;
  rightY?: (frame: PathFrame) => number;
}

/** 沿帧列铺设水平面片（顶面 / 路缘石带 / 人行道带）。 */
function appendRibbon(
  buffers: BufferBank,
  frames: PathFrame[],
  leftOffset: number,
  rightOffset: number,
  options: RibbonOptions = {},
): void {
  const { sampleHeight, leftY, rightY } = options;
  const startIndex = buffers.positions.length / 3;
  let distance = 0;
  for (let i = 0; i < frames.length; i += 1) {
    const frame = frames[i];
    if (i > 0) distance += distanceOf(frames[i - 1], frame);
    const lx = frame.x + frame.nx * leftOffset;
    const lz = frame.z + frame.nz * leftOffset;
    const rx = frame.x + frame.nx * rightOffset;
    const rz = frame.z + frame.nz * rightOffset;
    const ly = leftY ? leftY(frame) : sampleHeight ? sampleHeight(lx, lz) : frame.y;
    const ry = rightY ? rightY(frame) : sampleHeight ? sampleHeight(rx, rz) : frame.y;
    pushVertex(buffers, lx, ly, lz, 0, distance);
    pushVertex(buffers, rx, ry, rz, 1, distance);
  }
  for (let i = 0; i < frames.length - 1; i += 1) {
    const l0 = startIndex + i * 2;
    const r0 = l0 + 1;
    const l1 = l0 + 2;
    const r1 = l0 + 3;
    buffers.indices.push(l0, l1, r0, r0, l1, r1);
  }
}

/** 沿帧列偏移处生成竖向侧壁（路面外侧挡墙 / 人行道内外侧壁）。 */
function appendWall(
  buffers: BufferBank,
  frames: PathFrame[],
  offset: number,
  topY: (frame: PathFrame) => number,
  bottomY: (frame: PathFrame) => number,
  side: 'left' | 'right',
): void {
  const startIndex = buffers.positions.length / 3;
  let distance = 0;
  for (let i = 0; i < frames.length; i += 1) {
    const frame = frames[i];
    if (i > 0) distance += distanceOf(frames[i - 1], frame);
    const x = frame.x + frame.nx * offset;
    const z = frame.z + frame.nz * offset;
    pushVertex(buffers, x, topY(frame), z, distance, 1);
    pushVertex(buffers, x, bottomY(frame), z, distance, 0);
  }
  for (let i = 0; i < frames.length - 1; i += 1) {
    const t0 = startIndex + i * 2;
    const b0 = t0 + 1;
    const t1 = t0 + 2;
    const b1 = t0 + 3;
    if (side === 'left') buffers.indices.push(t0, b0, t1, t1, b0, b1);
    else buffers.indices.push(t0, t1, b0, t1, b1, b0);
  }
}

/** 端头封口面片（人行道带在焊接裁剪后暴露出的断面）。 */
function appendCap(
  buffers: BufferBank,
  frame: PathFrame,
  offsetA: number,
  offsetB: number,
  topA: number,
  topB: number,
  bottomA: number,
  bottomB: number,
  flip: boolean,
): void {
  const ax = frame.x + frame.nx * offsetA;
  const az = frame.z + frame.nz * offsetA;
  const bx = frame.x + frame.nx * offsetB;
  const bz = frame.z + frame.nz * offsetB;
  const base = buffers.positions.length / 3;
  pushVertex(buffers, ax, topA, az, 0, 1);
  pushVertex(buffers, bx, topB, bz, 1, 1);
  pushVertex(buffers, ax, bottomA, az, 0, 0);
  pushVertex(buffers, bx, bottomB, bz, 1, 0);
  if (flip) buffers.indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  else buffers.indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
}

function polylineLength(frames: PathFrame[]): number {
  let total = 0;
  for (let i = 1; i < frames.length; i += 1) total += distanceOf(frames[i - 1], frames[i]);
  return total;
}

function lerpFrame(a: PathFrame, b: PathFrame, t: number): PathFrame {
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

/** 按首尾里程裁剪帧列（用于路口处截断人行道带）。 */
function clipPathFrames(frames: PathFrame[], start: number, end: number): PathFrame[] {
  if (frames.length < 2) return [];
  const from = Math.max(0, start);
  const total = polylineLength(frames);
  const to = total - Math.max(0, end);
  if (to - from < 0.4) return [];
  const result: PathFrame[] = [];
  let distance = 0;
  let started = false;
  for (let i = 0; i < frames.length - 1; i += 1) {
    const a = frames[i];
    const b = frames[i + 1];
    const span = distanceOf(a, b);
    const segStart = distance;
    distance += span;
    if (span <= 1e-6) continue;
    if (distance <= from + 1e-6) continue;
    if (segStart >= to - 1e-6) break;
    const t0 = Math.max(0, (from - segStart) / span);
    const t1 = Math.min(1, (to - segStart) / span);
    if (!started) {
      started = true;
      result.push(lerpFrame(a, b, t0));
    }
    if (t1 >= 1 - 1e-6) {
      result.push(b);
    } else {
      result.push(lerpFrame(a, b, t1));
      break;
    }
  }
  return result.filter((frame, index) => {
    if (index === 0) return true;
    const prev = result[index - 1];
    return Math.hypot(frame.x - prev.x, frame.z - prev.z) > 1e-4;
  });
}

function toGeometry(buffers: BufferBank): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(buffers.positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(buffers.uvs, 2));
  geometry.setIndex(buffers.indices);
  geometry.computeVertexNormals();
  return geometry;
}

interface Trim {
  start?: number;
  end?: number;
}

/**
 * 构建单段道路带状几何体。
 *
 * 沿路径帧扫掠生成顶面（含车道标线所在铺装面）、路缘石带、自带人行道
 * 及内外侧壁，几何按材质槽位分组成组（groups），配合槽位材质数组渲染。
 */
export function buildEdgeGeometry(
  frames: PathFrame[],
  profile: RoadProfile,
  sampleHeight: HeightSampler | null,
  joint?: Trim,
  bandTrim?: Trim,
): THREE.BufferGeometry {
  const buffers = createBuffers();
  const { half, curb, inner } = profileMetrics(profile);
  const extended = extendFrames(frames, joint, sampleHeight);
  const surface = extended;
  if (surface.length < 2 || polylineLength(surface) < 0.5) return new THREE.BufferGeometry();

  const baseY = (frame: PathFrame, offset: number): number =>
    sampleHeight
      ? sampleHeight(frame.x + frame.nx * offset, frame.z + frame.nz * offset)
      : frame.y;
  const topAt = (frame: PathFrame, offset: number): number =>
    baseY(frame, offset) + profile.topHeight + profile.lift;

  const slots = roadMaterialSlots(profile);
  const surfaceSlot = slots.indexOf(profile.surface === 'concrete' ? 'concrete' : 'asphalt');
  const sidewalkSlot = slots.indexOf('concrete');
  const curbSlot = slots.indexOf('curb');
  const groups: { material: number; start: number; count: number }[] = [];
  const closeGroup = (material: number, start: number): void => {
    const count = buffers.indices.length - start;
    if (material >= 0 && count > 0) groups.push({ material, start, count });
  };

  const surfaceStart = buffers.indices.length;
  appendRibbon(buffers, surface, inner, -inner, {
    leftY: (frame) => topAt(frame, inner),
    rightY: (frame) => topAt(frame, -inner),
  });
  closeGroup(surfaceSlot, surfaceStart);

  if (curb > 0) {
    const curbStart = buffers.indices.length;
    appendRibbon(buffers, surface, half, inner, {
      leftY: (frame) => topAt(frame, half),
      rightY: (frame) => topAt(frame, inner),
    });
    appendRibbon(buffers, surface, -inner, -half, {
      leftY: (frame) => topAt(frame, -inner),
      rightY: (frame) => topAt(frame, -half),
    });
    closeGroup(curbSlot, curbStart);
  }

  const sidewalk = profile.sidewalk;
  const hasSidewalk = sidewalk !== null && sidewalk.width > 0.2;
  let bandBuilt = false;
  if (sidewalk && hasSidewalk) {
    const sw = Math.max(0.2, sidewalk.width);
    const swCurb = Math.min(Math.max(0.02, sidewalk.curbWidth), sw * 0.45);
    const outer = half + sw;
    const bandInner = half + swCurb;
    const band = clipPathFrames(extended, bandTrim?.start ?? 0, bandTrim?.end ?? 0);
    if (band.length >= 2) {
      bandBuilt = true;
      const bandTop = (frame: PathFrame, offset: number): number =>
        baseY(frame, offset) + profile.topHeight + profile.lift + sidewalk.height;
      const bandBottom = (frame: PathFrame, offset: number): number =>
        baseY(frame, offset) - sidewalk.thickness;

      const bandStart = buffers.indices.length;
      appendRibbon(buffers, band, outer, bandInner, {
        leftY: (frame) => bandTop(frame, outer),
        rightY: (frame) => bandTop(frame, bandInner),
      });
      appendRibbon(buffers, band, -bandInner, -outer, {
        leftY: (frame) => bandTop(frame, -bandInner),
        rightY: (frame) => bandTop(frame, -outer),
      });
      closeGroup(sidewalkSlot, bandStart);

      const bandCurbStart = buffers.indices.length;
      appendRibbon(buffers, band, bandInner, half, {
        leftY: (frame) => bandTop(frame, bandInner),
        rightY: (frame) => bandTop(frame, half),
      });
      appendRibbon(buffers, band, -half, -bandInner, {
        leftY: (frame) => bandTop(frame, -half),
        rightY: (frame) => bandTop(frame, -bandInner),
      });
      closeGroup(curbSlot, bandCurbStart);

      const wallStart = buffers.indices.length;
      appendWall(buffers, band, outer, (frame) => bandTop(frame, outer), (frame) => bandBottom(frame, outer), 'left');
      appendWall(buffers, band, -outer, (frame) => bandTop(frame, -outer), (frame) => bandBottom(frame, -outer), 'right');
      appendWall(buffers, band, half, (frame) => bandTop(frame, half), (frame) => topAt(frame, half), 'right');
      appendWall(buffers, band, -half, (frame) => bandTop(frame, -half), (frame) => topAt(frame, -half), 'left');

      const first = band[0];
      const last = band[band.length - 1];
      appendCap(buffers, first, bandInner, outer, bandTop(first, bandInner), bandTop(first, outer), bandBottom(first, bandInner), bandBottom(first, outer), true);
      appendCap(buffers, first, -outer, -bandInner, bandTop(first, -outer), bandTop(first, -bandInner), bandBottom(first, -outer), bandBottom(first, -bandInner), true);
      appendCap(buffers, first, half, bandInner, bandTop(first, half), bandTop(first, bandInner), bandBottom(first, half), bandBottom(first, bandInner), true);
      appendCap(buffers, first, -bandInner, -half, bandTop(first, -bandInner), bandTop(first, -half), bandBottom(first, -bandInner), bandBottom(first, -half), true);
      appendCap(buffers, last, bandInner, outer, bandTop(last, bandInner), bandTop(last, outer), bandBottom(last, bandInner), bandBottom(last, outer), false);
      appendCap(buffers, last, -outer, -bandInner, bandTop(last, -outer), bandTop(last, -bandInner), bandBottom(last, -outer), bandBottom(last, -bandInner), false);
      appendCap(buffers, last, half, bandInner, bandTop(last, half), bandTop(last, bandInner), bandBottom(last, half), bandBottom(last, bandInner), false);
      appendCap(buffers, last, -bandInner, -half, bandTop(last, -bandInner), bandTop(last, -half), bandBottom(last, -bandInner), bandBottom(last, -half), false);
      closeGroup(curbSlot, wallStart);
    }
  }

  const wallStart = buffers.indices.length;
  if (!bandBuilt) {
    appendWall(buffers, surface, half, (frame) => topAt(frame, half), (frame) => baseY(frame, half) - profile.thickness, 'left');
    appendWall(buffers, surface, -half, (frame) => topAt(frame, -half), (frame) => baseY(frame, -half) - profile.thickness, 'right');
  }
  closeGroup(curb > 0 ? curbSlot : surfaceSlot, wallStart);

  const geometry = toGeometry(buffers);
  for (const group of groups) {
    geometry.addGroup(group.start, group.count, group.material);
  }
  return geometry;
}

/** 抗锯齿线段覆盖：coord 接近 halfWidth 时在像素级做平滑过渡。 */
function lineAA(coord: Node<'float'>, halfWidth: number): Node<'float'> {
  const aa = fwidth(coord).max(1e-4);
  return smoothstep(float(halfWidth).add(aa), float(halfWidth).sub(aa), coord.abs());
}

/** 周期性网格线覆盖（混凝土伸缩缝）。 */
function gridLine(coord: Node<'float'>, period: number, halfWidth: number): Node<'float'> {
  const g = coord.div(period);
  const d2 = float(0.5).sub(fract(g).sub(0.5).abs());
  const aa = fwidth(g).max(1e-4);
  const hw = halfWidth / period;
  return smoothstep(float(hw).add(aa), float(hw).sub(aa), d2);
}

interface AsphaltMaterialOptions {
  color?: string;
  darkColor?: string;
  paintColor?: string;
  width: number;
  lanes: number;
  roughness?: number;
  metalness?: number;
}

/** 沥青路面材质：世界空间噪点颗粒 + 车道虚线 + 边缘实线 + 湿滑暗斑。 */
export function createAsphaltMaterial(options: AsphaltMaterialOptions): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial();
  const world = positionWorld;
  const surface = uv();
  const width = Math.max(1, options.width);
  const lanes = Math.max(1, Math.round(options.lanes ?? 2));
  const halfWidth = width / 2;
  const laneWidth = width / lanes;
  const across = surface.x.sub(0.5).mul(width);
  const along = surface.y;

  const blotch = mx_fractal_noise_float(world.mul(0.25), 3).mul(0.5).add(0.5);
  const base = mix(color(options.darkColor ?? '#24262b'), color(options.color ?? '#3b3f46'), blotch);
  const grit = mx_noise_float(world.mul(9)).mul(0.5).add(0.5);
  const gritFine = mx_noise_float(world.mul(26)).mul(0.5).add(0.5);
  const asphalt = base.mul(grit.mul(0.16).add(gritFine.mul(0.06)).add(0.9));
  const wet = smoothstep(0.74, 0.96, mx_fractal_noise_float(world.mul(0.12), 2).mul(0.5).add(0.5));
  const surfaceColor = mix(asphalt, asphalt.mul(0.55), wet);

  let paint = lineAA(across, 0.07);
  for (let i = 1; i < lanes; i += 1) {
    const offset = -halfWidth + laneWidth * i;
    if (Math.abs(offset) < 0.25) continue;
    const dash = step(fract(along.div(7)), 0.5);
    paint = paint.max(lineAA(across.sub(offset), 0.055).mul(dash));
  }
  const edgeOffset = halfWidth - 0.35;
  paint = paint.max(lineAA(across.abs().sub(edgeOffset), 0.055));

  material.colorNode = mix(surfaceColor, color(options.paintColor ?? '#d8d3c4'), paint);
  material.roughnessNode = mix(float(options.roughness ?? 0.93).sub(paint.mul(0.15)), float(0.34), wet);
  material.metalness = options.metalness ?? 0;
  material.userData.__owned = true;
  return material;
}

interface SurfaceMaterialOptions {
  color?: string;
  darkColor?: string;
  roughness?: number;
  metalness?: number;
}

/** 路口沥青材质：与路面一致但没有车道标线。 */
export function createJunctionMaterial(options: SurfaceMaterialOptions = {}): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial();
  const world = positionWorld;
  const blotch = mx_fractal_noise_float(world.mul(0.25), 3).mul(0.5).add(0.5);
  const base = mix(color(options.darkColor ?? '#24262b'), color(options.color ?? '#3b3f46'), blotch);
  const grit = mx_noise_float(world.mul(9)).mul(0.5).add(0.5);
  const gritFine = mx_noise_float(world.mul(26)).mul(0.5).add(0.5);
  const asphalt = base.mul(grit.mul(0.16).add(gritFine.mul(0.06)).add(0.9));
  const wet = smoothstep(0.74, 0.96, mx_fractal_noise_float(world.mul(0.12), 2).mul(0.5).add(0.5));
  material.colorNode = mix(asphalt, asphalt.mul(0.55), wet);
  material.roughnessNode = mix(float(options.roughness ?? 0.93), float(0.34), wet);
  material.metalness = options.metalness ?? 0;
  material.userData.__owned = true;
  return material;
}

const CONCRETE_JOINT_PERIOD = 1.2;

/** 混凝土材质：颗粒噪点 + 双向伸缩缝。 */
export function createConcreteMaterial(options: { color?: string; roughness?: number }): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial();
  const world = positionWorld;
  const speckle = mx_noise_float(world.mul(14)).mul(0.5).add(0.5);
  const grain = mx_noise_float(world.mul(38)).mul(0.5).add(0.5);
  const joints = gridLine(world.x, CONCRETE_JOINT_PERIOD, 0.02).max(
    gridLine(world.z, CONCRETE_JOINT_PERIOD, 0.02),
  );
  const base = color(options.color ?? '#b9b7b1');
  const surfaceColor = base
    .mul(speckle.mul(0.14).add(grain.mul(0.06)).add(0.82))
    .mul(joints.mul(-0.3).add(1));
  material.colorNode = surfaceColor;
  material.roughnessNode = float(options.roughness ?? 0.9);
  material.metalness = 0;
  material.userData.__owned = true;
  return material;
}

/** 路缘石材质：石头颗粒噪点。 */
export function createCurbMaterial(stoneColor = '#9c9a94'): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial();
  const world = positionWorld;
  const speckle = mx_noise_float(world.mul(16)).mul(0.5).add(0.5);
  const grain = mx_noise_float(world.mul(42)).mul(0.5).add(0.5);
  const base = color(stoneColor);
  material.colorNode = base.mul(speckle.mul(0.2).add(grain.mul(0.08)).add(0.78));
  material.roughnessNode = float(0.82);
  material.metalness = 0;
  material.userData.__owned = true;
  return material;
}

/** 斑马线涂料材质（带磨损噪点）。 */
export function createCrosswalkMaterial(paintColor = '#e6e2d8'): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial();
  const world = positionWorld;
  const wear = mx_noise_float(world.mul(6)).mul(0.5).add(0.5);
  const grain = mx_noise_float(world.mul(30)).mul(0.5).add(0.5);
  const base = color(paintColor);
  material.colorNode = base.mul(wear.mul(0.12).add(grain.mul(0.05)).add(0.86));
  material.roughnessNode = float(0.62);
  material.metalness = 0;
  material.userData.__owned = true;
  return material;
}

interface ZebraMaterialOptions {
  period: number;
  duty: number;
  paintColor?: string;
  roughness?: number;
}

/** 斑马线条纹材质：沿铺装宽度方向透明交错。 */
export function createZebraMaterial(options: ZebraMaterialOptions): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial();
  const world = positionWorld;
  const surface = uv();
  const period = Math.max(0.3, options.period);
  const duty = Math.min(0.9, Math.max(0.1, options.duty));
  const across = surface.x.div(period);
  const toEdge = float(0.5).sub(fract(across).sub(0.5).abs());
  const aa = fwidth(toEdge).max(1e-4);
  const stripe = smoothstep(float(duty * 0.5).add(aa), float(duty * 0.5).sub(aa), toEdge);
  const wear = mx_noise_float(world.mul(6)).mul(0.5).add(0.5);
  const grain = mx_noise_float(world.mul(30)).mul(0.5).add(0.5);
  const base = color(options.paintColor ?? '#e6e2d8');
  material.colorNode = base.mul(wear.mul(0.12).add(grain.mul(0.05)).add(0.86));
  material.opacityNode = stripe;
  material.roughnessNode = float(options.roughness ?? 0.62);
  material.metalness = 0;
  material.transparent = true;
  material.depthWrite = false;
  material.userData.__owned = true;
  return material;
}

const SAMPLE_SPACING = 2;

/** 纯白主色视为未配置，回退到剖面默认配色。 */
function plotColor(colorValue: string | undefined): string | undefined {
  return colorValue && colorValue.toLowerCase() !== '#ffffff' ? colorValue : undefined;
}

/** 资源库道路逐段构建入口：按资源 config 解析剖面并生成单段带状网格。 */
export function buildRoadPlotObject(options: RoadPlotBuildOptions): THREE.Mesh | null {
  if (options.points.length < 2) return null;
  const profile = roadProfileFromConfig(options.config);
  const samples = buildPathSamples(
    options.points,
    options.drawMode ?? 'curve',
    SAMPLE_SPACING,
    options.sampleHeight ?? null,
    0,
  );
  if (samples.length < 2) return null;
  let pathLength = 0;
  for (let i = 1; i < samples.length; i += 1) {
    pathLength += Math.hypot(samples[i].x - samples[i - 1].x, samples[i].z - samples[i - 1].z);
  }
  if (pathLength < 0.5) return null;

  const jointStart = Math.max(0, options.jointStart ?? 0);
  const jointEnd = Math.max(0, options.jointEnd ?? 0);
  const geometry = buildEdgeGeometry(pathFrames(samples), profile, options.sampleHeight ?? null, {
    start: jointStart,
    end: jointEnd,
  });
  if (!geometry.getAttribute('position')?.count) {
    geometry.dispose();
    return null;
  }

  const tint = plotColor(options.color);
  const materials = roadMaterialSlots(profile).map((slot) => {
    if (slot === 'curb') return createCurbMaterial();
    if (slot === 'concrete') {
      return createConcreteMaterial({ color: tint, roughness: options.roughness });
    }
    return createAsphaltMaterial({
      color: tint,
      // 车道线按实际铺装宽度（已扣除路缘石）分布，避免与路缘石错位
      width: roadSurfaceWidth(profile),
      lanes: profile.lanes,
      roughness: options.roughness,
      metalness: options.metalness,
    });
  });

  if (jointStart > 0 || jointEnd > 0) {
    materials.forEach((material) => {
      material.polygonOffset = true;
      material.polygonOffsetFactor = -1;
      material.polygonOffsetUnits = -1;
    });
  }

  const mesh = new THREE.Mesh(geometry, materials);
  mesh.userData.__noCastShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}