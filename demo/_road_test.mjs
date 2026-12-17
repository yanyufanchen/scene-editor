// 临时验证脚本：忠实复现 roadNetworkGeometry.ts 中的路口几何（不依赖 three）。
// 栅格化输出 ASCII，定位非垂直交叉路口破面位置。

const JUNCTION_CORNER_LIMIT = 8;
const JUNCTION_CORNER_LENGTH_RATIO = 0.85;
const JUNCTION_FILLET_RATIO = 1.4;
const JUNCTION_FILLET_OUTER_RATIO = 0.55;
const JUNCTION_FILLET_STEP = 0.16;
const JUNCTION_CORNER_MERGE = 0.06;
const ROAD_TRIM_RATIO = 0.82;
const JUNCTION_STRAIGHT_TOLERANCE = 0.12;

function rotate90(v) { return { x: -v.z, z: v.x }; }
function cross(a, b) { return a.x * b.z - a.z * b.x; }

function lineIntersect(p1, d1, p2, d2) {
  const denominator = cross(d1, d2);
  if (Math.abs(denominator) < 1e-9) return null;
  const t = cross({ x: p2.x - p1.x, z: p2.z - p1.z }, d2) / denominator;
  return { x: p1.x + t * d1.x, z: p1.z + t * d1.z };
}

function convexHull(points) {
  const sorted = points.slice().sort((a, b) => (a.x === b.x ? a.z - b.z : a.x - b.x));
  if (sorted.length <= 2) return sorted;
  const cross2 = (o, a, b) => (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
  const build = (list) => {
    const hull = [];
    list.forEach((point) => {
      while (hull.length >= 2 && cross2(hull[hull.length - 2], hull[hull.length - 1], point) <= 0) hull.pop();
      hull.push(point);
    });
    hull.pop();
    return hull;
  };
  return [...build(sorted), ...build(sorted.slice().reverse())];
}

function filletCorner(corner, p1, p2, radiusBase) {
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
  const points = [];
  for (let i = 0; i <= steps; i += 1) {
    const angle = start + (sweep * i) / steps;
    points.push({ x: cx + Math.cos(angle) * radius, z: cz + Math.sin(angle) * radius });
  }
  return points;
}

function armFootprint(arm) {
  return arm.halfWidth + (arm.sw > 0 ? arm.sw : 0);
}

function junctionHull(node, arms) {
  if (arms.length < 2) return null;
  const directions = arms
    .map((arm) => ({ ...arm, angle: Math.atan2(arm.dz, arm.dx) }))
    .sort((a, b) => a.angle - b.angle);
  const maxHalfWidth = Math.max(...directions.map((arm) => arm.halfWidth));
  const faces = directions.map((arm, index) => {
    const half = arm.halfWidth;
    const transverse = directions.filter(
      (other, otherIndex) => otherIndex !== index && Math.abs(Math.sin(other.angle - arm.angle)) > 0.2,
    );
    const reach = transverse.length ? Math.max(...transverse.map((other) => other.halfWidth)) : half;
    const ox = node.x + arm.dx * reach;
    const oz = node.z + arm.dz * reach;
    const nx = arm.nx, nz = arm.nz;
    return {
      arm,
      left: { x: ox + nx * half, z: oz + nz * half },
      right: { x: ox - nx * half, z: oz - nz * half },
    };
  });
  const corners = [];
  const filleted = [];
  const cornerLimit = maxHalfWidth * JUNCTION_CORNER_LIMIT;
  for (let i = 0; i < faces.length; i += 1) {
    const current = faces[i];
    const next = faces[(i + 1) % faces.length];
    const corner = lineIntersect(
      current.left, { x: current.arm.dx, z: current.arm.dz },
      next.right, { x: next.arm.dx, z: next.arm.dz },
    );
    if (!corner) continue;
    const limit = Math.min(cornerLimit, Math.min(current.arm.length, next.arm.length) * JUNCTION_CORNER_LENGTH_RATIO);
    if (Math.hypot(corner.x - node.x, corner.z - node.z) > limit) continue;
    const filletRadius = Math.max(
      Math.min(current.arm.halfWidth, next.arm.halfWidth) * JUNCTION_FILLET_RATIO,
      Math.min(armFootprint(current.arm), armFootprint(next.arm)) * JUNCTION_FILLET_OUTER_RATIO,
    );
    const arc = filletCorner(corner, current.left, next.right, filletRadius);
    if (arc.length <= 1) { corners.push(corner); continue; }
    corners.push(...arc);
    filleted.push(corner);
  }
  const sameCorner = (a, b) => Math.abs(a.x - b.x) < JUNCTION_CORNER_MERGE && Math.abs(a.z - b.z) < JUNCTION_CORNER_MERGE;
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

function offsetConvexPolygon(points, distance) {
  const count = points.length;
  if (count < 3 || distance <= 0) return [];
  const edges = [];
  for (let i = 0; i < count; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % count];
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const length = Math.hypot(ex, ez);
    if (length <= 1e-6) return [];
    edges.push({ ex: ex / length, ez: ez / length, nx: ez / length, nz: -ex / length });
  }
  const result = [];
  const maxMiter = distance * 2.5;
  for (let i = 0; i < count; i += 1) {
    const previous = edges[(i - 1 + count) % count];
    const current = edges[i];
    const vertex = points[i];
    const fromPrevious = { x: vertex.x + previous.nx * distance, z: vertex.z + previous.nz * distance };
    const fromCurrent = { x: vertex.x + current.nx * distance, z: vertex.z + current.nz * distance };
    const hit = lineIntersect(fromPrevious, { x: previous.ex, z: previous.ez }, fromCurrent, { x: current.ex, z: current.ez });
    if (!hit) { result.push(fromCurrent); continue; }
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

function junctionEdgeDistance(node, arm, hull) {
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
  if (!Number.isFinite(distance)) {
    const reach = hull.reduce((m, p) => Math.max(m, (p.x - node.x) * arm.dx + (p.z - node.z) * arm.dz), arm.halfWidth);
    return Math.max(arm.halfWidth, reach);
  }
  return distance;
}

function buildJunctionApronQuads(node, hull, arms, band) {
  const count = hull.length;
  if (count < 3) return [];
  const outer = offsetConvexPolygon(hull, band);
  if (outer.length !== count) return [];

  const normals = [];
  const lengths = [];
  for (let i = 0; i < count; i += 1) {
    const a = hull[i];
    const b = hull[(i + 1) % count];
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const length = Math.hypot(ex, ez) || 1e-6;
    normals.push({ x: ez / length, z: -ex / length });
    lengths.push(length);
  }

  const inRoadway = (x, z) => arms.some((arm) => {
    const dx = x - node.x;
    const dz = z - node.z;
    const along = dx * arm.dx + dz * arm.dz;
    if (along <= 0.02) return false;
    const lateral = Math.abs(dz * arm.dx - dx * arm.dz);
    return lateral < arm.halfWidth - 0.02;
  });
  const blockedAt = (x, z) => inRoadway(x, z);

  const runsOf = (index) => {
    const a = hull[index];
    const b = hull[(index + 1) % count];
    const normal = normals[index];
    const length = lengths[index];
    const steps = Math.min(128, Math.max(2, Math.ceil(length / 0.2)));
    const blocked = [];
    for (let k = 0; k <= steps; k += 1) {
      const s = k / steps;
      const innerX = a.x + (b.x - a.x) * s;
      const innerZ = a.z + (b.z - a.z) * s;
      blocked.push(blockedAt(innerX + normal.x * band * 0.5, innerZ + normal.z * band * 0.5));
    }
    const runs = [];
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
  const lerpPoint = (a, b, s) => ({ x: a.x + (b.x - a.x) * s, z: a.z + (b.z - a.z) * s });

  const quads = [];
  for (let i = 0; i < count; i += 1) {
    const previous = (i - 1 + count) % count;
    const vertex = hull[i];
    const nearPrev = { x: vertex.x + normals[previous].x * band, z: vertex.z + normals[previous].z * band };
    const nearCur = { x: vertex.x + normals[i].x * band, z: vertex.z + normals[i].z * band };
    const far = outer[i];
    if ([vertex, nearPrev, nearCur, far].some((point) => inRoadway(point.x, point.z))) continue;
    quads.push([vertex, nearPrev, far, nearCur]);
  }
  for (let i = 0; i < count; i += 1) {
    const a = hull[i];
    const b = hull[(i + 1) % count];
    const normal = normals[i];
    runsByEdge[i].forEach(({ s0, s1 }) => {
      const innerA = lerpPoint(a, b, s0);
      const innerB = lerpPoint(a, b, s1);
      const outerA = { x: innerA.x + normal.x * band, z: innerA.z + normal.z * band };
      const outerB = { x: innerB.x + normal.x * band, z: innerB.z + normal.z * band };
      quads.push([innerA, innerB, outerB, outerA]);
    });
  }
  return quads;
}

function pointInPoly(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.z > p.z) !== (b.z > p.z) && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

function render(name, node, arms, band, label) {
  const hull = junctionHull(node, arms);
  if (!hull) { console.log(name + ': 无路口凸包'); return; }
  const quads = buildJunctionApronQuads(node, hull, arms, band);

  const ext = 8;
  const step = 0.4;
  const minX = -ext, maxX = ext, minZ = -ext, maxZ = ext;
  const cols = Math.round((maxX - minX) / step);
  const rows = Math.round((maxZ - minZ) / step);
  const grid = Array.from({ length: rows }, () => new Array(cols).fill('.'));

  const setCell = (x, z, ch) => {
    const c = Math.round((x - minX) / step);
    const r = Math.round((z - minZ) / step);
    if (c >= 0 && c < cols && r >= 0 && r < rows) grid[r][c] = ch;
  };
  const fillTri = (a, b, c, ch) => {
    const minx = Math.min(a.x, b.x, c.x), maxx = Math.max(a.x, b.x, c.x);
    const minz = Math.min(a.z, b.z, c.z), maxz = Math.max(a.z, b.z, c.z);
    for (let r = 0; r < rows; r++) {
      for (let col = 0; col < cols; col++) {
        const x = minX + (col + 0.5) * step;
        const z = minZ + (r + 0.5) * step;
        if (x < minx || x > maxx || z < minz || z > maxz) continue;
        if (pointInPoly({ x, z }, [a, b, c])) grid[r][col] = ch;
      }
    }
  };
  const fillPoly = (poly, ch) => {
    for (let i = 1; i < poly.length - 1; i++) fillTri(poly[0], poly[i], poly[i + 1], ch);
  };

  // 路口面
  fillPoly(hull, 'H');
  // 道路带 + 人行道带
  for (const arm of arms) {
    const edge = Math.min(junctionEdgeDistance(node, arm, hull), arm.length * 0.45);
    const trim = Math.min(arm.halfWidth * ROAD_TRIM_RATIO, arm.length * 0.45, edge);
    // 道路带（从 trim 到 arm.length）
    const roadPts = [];
    for (let t = trim; t <= arm.length; t += 0.5) {
      roadPts.push({ x: node.x + arm.dx * t + arm.nx * arm.halfWidth, z: node.z + arm.dz * t + arm.nz * arm.halfWidth });
      roadPts.push({ x: node.x + arm.dx * t - arm.nx * arm.halfWidth, z: node.z + arm.dz * t - arm.nz * arm.halfWidth });
    }
    if (roadPts.length >= 3) fillPoly(convexHull(roadPts), 'S');
    // 人行道带（从 edge 到 arm.length，half..half+sw）
    const sw = arm.sw;
    if (sw > 0) {
      const sidePts = [];
      for (let t = edge; t <= arm.length; t += 0.5) {
        sidePts.push({ x: node.x + arm.dx * t + arm.nx * arm.halfWidth, z: node.z + arm.dz * t + arm.nz * arm.halfWidth });
        sidePts.push({ x: node.x + arm.dx * t + arm.nx * (arm.halfWidth + sw), z: node.z + arm.dz * t + arm.nz * (arm.halfWidth + sw) });
        sidePts.push({ x: node.x + arm.dx * t - arm.nx * arm.halfWidth, z: node.z + arm.dz * t - arm.nz * arm.halfWidth });
        sidePts.push({ x: node.x + arm.dx * t - arm.nx * (arm.halfWidth + sw), z: node.z + arm.dz * t - arm.nz * (arm.halfWidth + sw) });
      }
      if (sidePts.length >= 3) fillPoly(convexHull(sidePts), 'B');
    }
  }
  // 裙边
  for (const q of quads) {
    fillTri(q[0], q[1], q[2], 'A');
    fillTri(q[0], q[2], q[3], 'A');
  }

  console.log('\n===== ' + name + ' =====');
  for (let r = rows - 1; r >= 0; r--) console.log(grid[r].join(''));
}

function makeArm(angleDeg, halfWidth, sw, length) {
  const a = (angleDeg * Math.PI) / 180;
  const dir = { x: Math.cos(a), z: Math.sin(a) };
  const normal = rotate90(dir);
  return { dx: dir.x, dz: dir.z, nx: normal.x, nz: normal.z, halfWidth, sw, length };
}

const node = { x: 0, z: 0 };
const half = 1.5, sw = 1.0, len = 10;

render('90度十字', node, [makeArm(0, half, sw, len), makeArm(90, half, sw, len), makeArm(180, half, sw, len), makeArm(270, half, sw, len)], sw);
render('45度十字', node, [makeArm(0, half, sw, len), makeArm(45, half, sw, len), makeArm(180, half, sw, len), makeArm(225, half, sw, len)], sw);
render('60度十字', node, [makeArm(0, half, sw, len), makeArm(60, half, sw, len), makeArm(180, half, sw, len), makeArm(240, half, sw, len)], sw);
render('45度T型', node, [makeArm(0, half, sw, len), makeArm(45, half, sw, len), makeArm(180, half, sw, len)], sw);
render('60度T型', node, [makeArm(0, half, sw, len), makeArm(60, half, sw, len), makeArm(180, half, sw, len)], sw);