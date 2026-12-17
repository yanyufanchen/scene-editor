/**
 * 路网拓扑工具（节点 + 边）。
 *
 * 对齐 Cities: Skylines 2 的道路数据模型：
 * - RoadNetworkNode 是路段端点或路口；
 * - RoadNetworkSegment 是两端节点之间的贝塞尔路段；
 * - 新路段落点靠近既有节点时复用该节点，落在既有路段中间时把路段
 *   一分为二生成 T 型路口，跨越既有路段时自动生成交点节点。
 *
 * 这里只做纯数据运算（不依赖 three），供编辑器提交与 SDK 预览共用。
 */
import { createId } from './defaults';
import { roadStyleOfKind } from './roadProfile';
import type {
  RoadEdgeStyle,
  RoadNetwork,
  RoadNetworkNode,
  RoadNetworkSegment,
  SceneModel,
  Vec2,
  Vec3,
} from './types/scene';

/** 端点吸附半径（米）：落点靠近既有节点时直接复用节点。 */
export const ROAD_NODE_SNAP_RADIUS = 4;
/** 路段吸附半径（米）：落点落在路段中间时拆分为 T 型路口。 */
export const ROAD_SEGMENT_SNAP_RADIUS = 2.5;
/** 节点重合合并半径（米）。 */
export const ROAD_NODE_MERGE_RADIUS = 0.8;
/** 最小路段长度（米）：短于该值的碎片路段与冗余节点会被自动清理。 */
export const ROAD_MIN_SEGMENT_LENGTH = 1;

/** 从模型扩展属性中读取路网数据（非路网模型返回 null）。 */
export function roadNetworkOf(model: SceneModel): RoadNetwork | null {
  const raw = model.props?.network;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const network = raw as RoadNetwork;
  if (!Array.isArray(network.nodes) || !Array.isArray(network.segments)) return null;
  return network;
}

/** 新建空路网。 */
export function createRoadNetwork(kind: RoadNetwork['kind'] = 'mixed'): RoadNetwork {
  return { kind, nodes: [], segments: [] };
}

/** 路段的三维点列：起点节点 + 控制点 + 终点节点。 */
export function roadSegmentPoints(
  network: RoadNetwork,
  segment: RoadNetworkSegment,
): Vec2[] | null {
  const from = network.nodes.find((node) => node.id === segment.from);
  const to = network.nodes.find((node) => node.id === segment.to);
  if (!from || !to) return null;
  return [
    { x: from.x, z: from.z },
    ...(segment.controls ?? []).map((control) => ({ x: control.x, z: control.z })),
    { x: to.x, z: to.z },
  ];
}

/** 边线样式：优先取边自身的 style，旧版路网回退到整体 kind。 */
export function roadSegmentStyle(
  network: RoadNetwork,
  segment: RoadNetworkSegment,
): RoadEdgeStyle {
  return segment.style ?? roadStyleOfKind(network.kind);
}

function distanceOf(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

/** 按固定间距沿折线重采样。 */
function resamplePath(points: Vec2[], spacing: number): Vec2[] {
  if (points.length < 2) return points.map((point) => ({ x: point.x, z: point.z }));
  const cumulative: number[] = [0];
  for (let i = 1; i < points.length; i += 1) {
    cumulative.push(cumulative[i - 1] + distanceOf(points[i - 1], points[i]));
  }
  const length = cumulative[cumulative.length - 1];
  if (length < 1e-6) {
    return [
      { x: points[0].x, z: points[0].z },
      { x: points[points.length - 1].x, z: points[points.length - 1].z },
    ];
  }
  const count = Math.max(1, Math.ceil(length / Math.max(0.2, spacing)));
  const result: Vec2[] = [];
  let cursor = 0;
  for (let i = 0; i <= count; i += 1) {
    const target = (length * i) / count;
    while (cursor < cumulative.length - 2 && cumulative[cursor + 1] < target) cursor += 1;
    const a = points[cursor];
    const b = points[cursor + 1];
    const span = cumulative[cursor + 1] - cumulative[cursor] || 1;
    const t = (target - cumulative[cursor]) / span;
    result.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
  }
  return result;
}

/** 二次贝塞尔采样：三点成段，中间点为控制点。 */
function sampleQuadratic(start: Vec2, control: Vec2, end: Vec2, density = 32): Vec2[] {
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

/** 均匀 Catmull-Rom 样条采样（与 three 的 catmullrom + 0.5 张力一致）。 */
function sampleCatmullRom(points: Vec2[], perSegment = 10): Vec2[] {
  if (points.length < 3) return points.slice();
  const get = (index: number): Vec2 => points[Math.max(0, Math.min(points.length - 1, index))];
  const result: Vec2[] = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = get(i - 1);
    const p1 = get(i);
    const p2 = get(i + 1);
    const p3 = get(i + 2);
    for (let step = 0; step < perSegment; step += 1) {
      const t = step / perSegment;
      const t2 = t * t;
      const t3 = t2 * t;
      result.push({
        x:
          0.5 *
          (2 * p1.x +
            (-p0.x + p2.x) * t +
            (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
            (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        z:
          0.5 *
          (2 * p1.z +
            (-p0.z + p2.z) * t +
            (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 +
            (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3),
      });
    }
  }
  result.push({ x: points[points.length - 1].x, z: points[points.length - 1].z });
  return result;
}

/**
 * 把绘制点列转换成等间距采样路径。
 *
 * 控制点数量决定曲线形式：0 个控制点为直线，1 个为二次贝塞尔，
 * 多个为平滑样条，与渲染侧的道路几何生成规则保持一致。
 */
export function sampleRoadPath(
  points: Vec2[],
  mode: 'line' | 'curve' = 'curve',
  spacing = 2,
): Vec2[] {
  if (points.length < 2) return points.map((point) => ({ x: point.x, z: point.z }));
  const controls = points.length - 2;
  const dense =
    mode === 'curve' && controls === 1
      ? sampleQuadratic(points[0], points[1], points[2])
      : mode === 'curve' && controls >= 2
        ? sampleCatmullRom(points)
        : points;
  return resamplePath(dense, spacing);
}

/** 路段采样路径（世界坐标 xz）。 */
export function sampleRoadSegment(
  network: RoadNetwork,
  segment: RoadNetworkSegment,
  spacing = 2,
): Vec2[] {
  const points = roadSegmentPoints(network, segment);
  if (!points) return [];
  return sampleRoadPath(points, 'curve', spacing);
}

/** 路段长度（米）。 */
export function roadSegmentLength(network: RoadNetwork, segment: RoadNetworkSegment): number {
  const samples = sampleRoadSegment(network, segment);
  let total = 0;
  for (let i = 1; i < samples.length; i += 1) total += distanceOf(samples[i - 1], samples[i]);
  return total;
}

/** 点到线段的最近点（返回投影点与距离）。 */
function projectOnEdge(point: Vec2, a: Vec2, b: Vec2): { point: Vec2; distance: number } {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lengthSq = dx * dx + dz * dz;
  if (lengthSq < 1e-9) {
    return { point: { x: a.x, z: a.z }, distance: distanceOf(point, a) };
  }
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.z - a.z) * dz) / lengthSq));
  const projected = { x: a.x + dx * t, z: a.z + dz * t };
  return { point: projected, distance: distanceOf(point, projected) };
}

/** 两条二维线段求交（不含平行重合）。 */
function intersectEdges(a1: Vec2, a2: Vec2, b1: Vec2, b2: Vec2): Vec2 | null {
  const rx = a2.x - a1.x;
  const rz = a2.z - a1.z;
  const sx = b2.x - b1.x;
  const sz = b2.z - b1.z;
  const denominator = rx * sz - rz * sx;
  if (Math.abs(denominator) < 1e-9) return null;
  const t = ((b1.x - a1.x) * sz - (b1.z - a1.z) * sx) / denominator;
  const u = ((b1.x - a1.x) * rz - (b1.z - a1.z) * rx) / denominator;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { x: a1.x + rx * t, z: a1.z + rz * t };
}

/** 在既有路网中查找最近的节点（吸附用）。 */
export function nearestRoadNode(
  network: RoadNetwork,
  point: Vec2,
  radius = ROAD_NODE_SNAP_RADIUS,
): { node: RoadNetworkNode; distance: number } | null {
  let best: { node: RoadNetworkNode; distance: number } | null = null;
  network.nodes.forEach((node) => {
    const distance = distanceOf(point, node);
    if (distance > radius) return;
    if (!best || distance < best.distance) best = { node, distance };
  });
  return best;
}

/** 在既有路段上查找最近点（T 型路口吸附用）。 */
export function nearestRoadPointOnSegment(
  network: RoadNetwork,
  point: Vec2,
  radius = ROAD_SEGMENT_SNAP_RADIUS,
): { point: Vec2; segment: RoadNetworkSegment; distance: number } | null {
  let best: { point: Vec2; segment: RoadNetworkSegment; distance: number } | null = null;
  network.segments.forEach((segment) => {
    const samples = sampleRoadSegment(network, segment, 1.5);
    for (let i = 1; i < samples.length; i += 1) {
      const hit = projectOnEdge(point, samples[i - 1], samples[i]);
      if (hit.distance > radius) continue;
      if (!best || hit.distance < best.distance) {
        best = { point: hit.point, segment, distance: hit.distance };
      }
    }
  });
  return best;
}

/** 把任意点吸附到路网：优先节点，其次路段内部。 */
export function snapToRoadNetwork(
  network: RoadNetwork,
  point: Vec2,
  options: { nodeRadius?: number; segmentRadius?: number } = {},
): { x: number; z: number } | null {
  const node = nearestRoadNode(network, point, options.nodeRadius ?? ROAD_NODE_SNAP_RADIUS);
  if (node) return { x: node.node.x, z: node.node.z };
  const onSegment = nearestRoadPointOnSegment(
    network,
    point,
    options.segmentRadius ?? ROAD_SEGMENT_SNAP_RADIUS,
  );
  if (onSegment) return { x: onSegment.point.x, z: onSegment.point.z };
  return null;
}

/** 新路段输入：绘制点列 + 路宽 / 车道。 */
export interface RoadSegmentInput {
  /** 起点 + 控制点（可空）+ 终点。 */
  points: Vec2[];
  mode: 'line' | 'curve';
  width: number;
  lanes: number;
  /** 边线样式：公路 / 人行道共用拓扑，仅剖面不同。 */
  style?: RoadEdgeStyle;
  /** 节点高程采样（未提供时高程记 0）。 */
  sampleHeight?: ((x: number, z: number) => number) | null;
}

/** 采样路径裁剪：取出 [start, end] 里程区间内的点（两端精确插值）。 */
function slicePath(path: Vec2[], start: number, end: number): Vec2[] {
  const cumulative: number[] = [0];
  for (let i = 1; i < path.length; i += 1) {
    cumulative.push(cumulative[i - 1] + distanceOf(path[i - 1], path[i]));
  }
  const total = cumulative[cumulative.length - 1];
  const from = Math.max(0, Math.min(total, start));
  const to = Math.max(from, Math.min(total, end));

  const at = (distance: number): Vec2 => {
    let index = 0;
    while (index < cumulative.length - 2 && cumulative[index + 1] < distance) index += 1;
    const a = path[index];
    const b = path[Math.min(path.length - 1, index + 1)];
    const span = cumulative[index + 1] - cumulative[index] || 1;
    const t = Math.max(0, Math.min(1, (distance - cumulative[index]) / span));
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
  };

  const result: Vec2[] = [at(from)];
  path.forEach((point, index) => {
    if (index === 0) return;
    const distance = cumulative[index];
    if (distance > from + 1e-6 && distance < to - 1e-6) {
      result.push({ x: point.x, z: point.z });
    }
  });
  result.push(at(to));
  return result;
}

/**
 * 采样点列降采样为路段控制点。
 *
 * 控制点数量为 1 时渲染侧会按二次贝塞尔解释（该点是控制点而非曲线上的点），
 * 因此这里刻意避开「恰好 1 个控制点」的情况。
 */
function simplifyControls(
  points: Vec2[],
  maxControls: number,
  heightOf: (x: number, z: number) => number,
): Vec3[] {
  const interior = points.slice(1, -1);
  if (interior.length <= 1) return [];
  const make = (point: Vec2): Vec3 => ({ x: point.x, y: heightOf(point.x, point.z), z: point.z });
  const count = Math.min(maxControls, interior.length);
  if (count >= interior.length) {
    return interior.map(make);
  }
  const result: Vec3[] = [];
  for (let i = 0; i < count; i += 1) {
    const index = Math.min(
      interior.length - 1,
      Math.max(0, Math.round((i * (interior.length - 1)) / (count - 1))),
    );
    result.push(make(interior[index]));
  }
  return result;
}
/**
 * 把一段绘制路落进路网，返回新的路网数据（纯函数，不修改入参）。
 *
 * 处理顺序：端点吸附 → 交点拆分 → 生成子路段 → 清理碎片与冗余节点。
 */
export function appendRoadSegment(network: RoadNetwork, input: RoadSegmentInput): RoadNetwork {
  const points = input.points.map((point) => ({ x: point.x, z: point.z }));
  if (points.length < 2) return network;

  const nodes: RoadNetworkNode[] = network.nodes.map((node) => ({ ...node }));
  const segments: RoadNetworkSegment[] = network.segments.map((segment) => ({
    ...segment,
    controls: segment.controls ? segment.controls.map((control) => ({ ...control })) : undefined,
  }));
  const heightOf = (x: number, z: number): number =>
    input.sampleHeight ? input.sampleHeight(x, z) : 0;

  const nodeById = (id: string): RoadNetworkNode | undefined =>
    nodes.find((node) => node.id === id);
  const samplesOf = (segment: RoadNetworkSegment): Vec2[] => {
    const from = nodeById(segment.from);
    const to = nodeById(segment.to);
    if (!from || !to) return [];
    return sampleRoadPath(
      [
        { x: from.x, z: from.z },
        ...(segment.controls ?? []).map((control) => ({ x: control.x, z: control.z })),
        { x: to.x, z: to.z },
      ],
      'curve',
      1.5,
    );
  };

  const projectOnNetwork = (
    point: Vec2,
    radius: number,
  ): { point: Vec2; segment: RoadNetworkSegment } | null => {
    const best: { value: { point: Vec2; segment: RoadNetworkSegment; distance: number } | null } =
      { value: null };
    segments.forEach((segment) => {
      const samples = samplesOf(segment);
      for (let i = 1; i < samples.length; i += 1) {
        const hit = projectOnEdge(point, samples[i - 1], samples[i]);
        if (hit.distance > radius) continue;
        if (!best.value || hit.distance < best.value.distance) {
          best.value = { point: hit.point, segment, distance: hit.distance };
        }
      }
    });
    const found = best.value;
    return found ? { point: found.point, segment: found.segment } : null;
  };

  const addNode = (point: Vec2): RoadNetworkNode => {
    const node: RoadNetworkNode = {
      id: createId('rn'),
      x: point.x,
      y: heightOf(point.x, point.z),
      z: point.z,
    };
    nodes.push(node);
    return node;
  };

  /** 把路段在指定点一分为二，返回该处的路口节点。 */
  const splitSegmentAt = (segment: RoadNetworkSegment, point: Vec2): RoadNetworkNode | null => {
    const from = nodeById(segment.from);
    const to = nodeById(segment.to);
    if (!from || !to) return null;
    const samples = samplesOf(segment);
    let cutIndex = 0;
    let cutDistance = Number.POSITIVE_INFINITY;
    samples.forEach((sample, index) => {
      const distance = distanceOf(sample, point);
      if (distance < cutDistance) {
        cutDistance = distance;
        cutIndex = index;
      }
    });
    const node = addNode(point);
    const head = [...samples.slice(0, cutIndex + 1), { x: point.x, z: point.z }];
    const tail = [{ x: point.x, z: point.z }, ...samples.slice(cutIndex)];
    const index = segments.indexOf(segment);
    if (index === -1) return node;
    segments.splice(index, 1);
    segments.push(
      {
        id: createId('rs'),
        from: from.id,
        to: node.id,
        controls: simplifyControls(head, 6, heightOf),
        width: segment.width,
        lanes: segment.lanes,
        style: segment.style,
      },
      {
        id: createId('rs'),
        from: node.id,
        to: to.id,
        controls: simplifyControls(tail, 6, heightOf),
        width: segment.width,
        lanes: segment.lanes,
        style: segment.style,
      },
    );
    return node;
  };

  /**
   * 端点落地：优先复用既有节点，其次在既有路段上拆分出 T 型路口，
   * 都没有则新建节点。
   */
  const resolveEndpoint = (point: Vec2): RoadNetworkNode => {
    const existing = nodes.find((node) => distanceOf(point, node) <= ROAD_NODE_MERGE_RADIUS);
    if (existing) return existing;
    const hit = projectOnNetwork(point, ROAD_SEGMENT_SNAP_RADIUS);
    if (hit) {
      const node = splitSegmentAt(hit.segment, hit.point);
      if (node) return node;
    }
    return addNode(point);
  };

  const startNode = resolveEndpoint(points[0]);
  const endNode = resolveEndpoint(points[points.length - 1]);
  if (startNode.id === endNode.id) return network;

  // 端点被吸附到既有节点 / 路段上时把路径首尾对齐到节点，保证路段与路口严丝合缝
  points[0] = { x: startNode.x, z: startNode.z };
  points[points.length - 1] = { x: endNode.x, z: endNode.z };

  const path = sampleRoadPath(points, input.mode, 1.5);
  const cumulative: number[] = [0];
  for (let i = 1; i < path.length; i += 1) {
    cumulative.push(cumulative[i - 1] + distanceOf(path[i - 1], path[i]));
  }
  const total = cumulative[cumulative.length - 1];
  if (total < ROAD_MIN_SEGMENT_LENGTH) return network;

  // 与既有路段交叉：在交点处自动生成路口节点
  const crossings: { distance: number; point: Vec2 }[] = [];
  segments.forEach((segment) => {
    const samples = samplesOf(segment);
    for (let i = 1; i < path.length; i += 1) {
      const a1 = path[i - 1];
      const a2 = path[i];
      for (let j = 1; j < samples.length; j += 1) {
        const hit = intersectEdges(a1, a2, samples[j - 1], samples[j]);
        if (!hit) continue;
        crossings.push({ distance: cumulative[i - 1] + distanceOf(a1, hit), point: hit });
      }
    }
  });

  const stops: { distance: number; node: RoadNetworkNode }[] = [
    { distance: 0, node: startNode },
    { distance: total, node: endNode },
  ];
  crossings
    .sort((a, b) => a.distance - b.distance)
    .forEach((crossing) => {
      if (crossing.distance < ROAD_MIN_SEGMENT_LENGTH) return;
      if (total - crossing.distance < ROAD_MIN_SEGMENT_LENGTH) return;
      if (
        stops.some((stop) => Math.abs(stop.distance - crossing.distance) < ROAD_MIN_SEGMENT_LENGTH)
      ) {
        return;
      }
      const hit = projectOnNetwork(crossing.point, 1.5);
      const node = hit ? splitSegmentAt(hit.segment, hit.point) : addNode(crossing.point);
      if (!node) return;
      stops.push({ distance: crossing.distance, node });
    });

  stops.sort((a, b) => a.distance - b.distance);

  // 未被交点拆分的整段路直接沿用绘制控制点：三点成段时该点即二次贝塞尔
  // 控制点，与渲染侧规则完全一致；被拆分后才退回按采样路径降采样。
  const untouched = stops.length === 2;
  const authoredControls: Vec3[] =
    untouched && input.mode === 'curve'
      ? points.slice(1, -1).map((point) => ({
          x: point.x,
          y: heightOf(point.x, point.z),
          z: point.z,
        }))
      : [];

  for (let i = 1; i < stops.length; i += 1) {
    const previous = stops[i - 1];
    const current = stops[i];
    if (previous.node.id === current.node.id) continue;
    if (current.distance - previous.distance < 0.3) continue;
    const slice = slicePath(path, previous.distance, current.distance);
    segments.push({
      id: createId('rs'),
      from: previous.node.id,
      to: current.node.id,
      controls: untouched
        ? authoredControls
        : simplifyControls(slice, 6, heightOf),
      width: Math.max(1, input.width),
      lanes: input.style === 'SIDEWALK' ? 0 : Math.max(1, Math.round(input.lanes)),
      style: input.style,
    });
  }

  return cleanupRoadNetwork({ kind: network.kind, nodes, segments });
}

/** 清理冗余：合并重合节点、删除过短碎片路段、丢弃孤立节点。 */
export function cleanupRoadNetwork(network: RoadNetwork): RoadNetwork {
  const nodes: RoadNetworkNode[] = network.nodes.map((node) => ({ ...node }));
  let segments: RoadNetworkSegment[] = network.segments.map((segment) => ({
    ...segment,
    controls: segment.controls ? segment.controls.map((control) => ({ ...control })) : undefined,
  }));

  // 1) 重合节点合并：把落在同一位置的节点引用改到第一个节点上
  const removed = new Set<string>();
  nodes.forEach((node, index) => {
    if (removed.has(node.id)) return;
    nodes.slice(index + 1).forEach((other) => {
      if (removed.has(other.id)) return;
      if (distanceOf(node, other) > ROAD_NODE_MERGE_RADIUS) return;
      segments.forEach((segment) => {
        if (segment.from === other.id) segment.from = node.id;
        if (segment.to === other.id) segment.to = node.id;
      });
      removed.add(other.id);
    });
  });

  // 2) 丢弃自环与过短碎片路段
  const nodeById = (id: string): RoadNetworkNode | undefined =>
    nodes.find((node) => node.id === id);
  segments = segments.filter((segment) => {
    if (removed.has(segment.from) || removed.has(segment.to)) return false;
    if (segment.from === segment.to) return false;
    const from = nodeById(segment.from);
    const to = nodeById(segment.to);
    if (!from || !to) return false;
    const points = [
      { x: from.x, z: from.z },
      ...(segment.controls ?? []).map((control) => ({ x: control.x, z: control.z })),
      { x: to.x, z: to.z },
    ];
    const samples = sampleRoadPath(points, 'curve', 1.5);
    let length = 0;
    for (let i = 1; i < samples.length; i += 1) length += distanceOf(samples[i - 1], samples[i]);
    return length >= ROAD_MIN_SEGMENT_LENGTH;
  });

  // 3) 丢弃不再被任何路段引用的节点
  const used = new Set<string>();
  segments.forEach((segment) => {
    used.add(segment.from);
    used.add(segment.to);
  });
  const liveNodes = nodes.filter((node) => !removed.has(node.id) && used.has(node.id));
  return { kind: network.kind, nodes: liveNodes, segments };
}
/** 把路网节点 / 控制点整体平移（局部坐标 ↔ 世界坐标换算）。 */
export function translateRoadNetwork(
  network: RoadNetwork,
  offset: { x: number; z: number },
): RoadNetwork {
  return {
    kind: network.kind,
    nodes: network.nodes.map((node) => ({ ...node, x: node.x + offset.x, z: node.z + offset.z })),
    segments: network.segments.map((segment) => ({
      ...segment,
      controls: segment.controls
        ? segment.controls.map((control) => ({ ...control, x: control.x + offset.x, z: control.z + offset.z }))
        : undefined,
    })),
  };
}

/** 合并多个路网（节点与路段直接拼接，重合节点由 cleanup 归并）。 */
export function mergeRoadNetworks(
  networks: RoadNetwork[],
  kind: RoadNetwork['kind'] = 'mixed',
): RoadNetwork {
  return {
    kind,
    nodes: networks.flatMap((network) => network.nodes.map((node) => ({ ...node }))),
    segments: networks.flatMap((network) =>
      network.segments.map((segment) => ({
        ...segment,
        controls: segment.controls ? segment.controls.map((control) => ({ ...control })) : undefined,
      })),
    ),
  };
}

/**
 * 判断一条待绘制路径是否与该路网相接：端点靠近节点、端点靠近路段、
 * 或路径与既有路段相交，任一成立即视为应当并入同一路网。
 */
export function roadNetworkTouchesPath(
  network: RoadNetwork,
  points: Vec2[],
  mode: 'line' | 'curve' = 'curve',
): boolean {
  if (network.nodes.length === 0 || network.segments.length === 0) return false;
  if (points.length < 2) return false;

  const start = points[0];
  const end = points[points.length - 1];
  if (nearestRoadNode(network, start) || nearestRoadNode(network, end)) return true;
  if (nearestRoadPointOnSegment(network, start) || nearestRoadPointOnSegment(network, end)) {
    return true;
  }

  const path = sampleRoadPath(points, mode, 1.5);
  let touched = false;
  network.segments.forEach((segment) => {
    if (touched) return;
    const samples = sampleRoadSegment(network, segment, 1.5);
    for (let i = 1; i < path.length && !touched; i += 1) {
      for (let j = 1; j < samples.length; j += 1) {
        if (intersectEdges(path[i - 1], path[i], samples[j - 1], samples[j])) {
          touched = true;
          break;
        }
      }
    }
  });
  return touched;
}