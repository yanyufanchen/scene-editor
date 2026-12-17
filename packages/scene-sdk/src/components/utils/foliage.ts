/**
 * 写实绿化构件库（灌木 / 绿篱 / 草坪垫层）。
 *
 * 建筑组件里的绿化过去用「单色球体 + 平面草坪」表达，近看像卡通积木。
 * 这里改为三层细节叠加：
 *   1. 程序化贴图：叶簇斑驳颜色贴图、叶片剪影贴图、草坪颜色/粗糙度/法线贴图；
 *   2. 灌木体块：多个顶点扰动的低多边形叶簇球，分深/浅两种绿色调；
 *   3. 叶片卡片：在灌木外壳上散布带 alpha 剪影的叶片面片，形成真实轮廓。
 * 草坪垫层材质供 `vegetation/grassKit.ts` 的实例化草叶草地作底色使用，
 * 真正的草叶由 InstancedMesh 批量绘制，不再依赖交叉草簇面片。
 * 乔木 / 灌木的枝干叶片由 ez-tree 生成（见 `vegetation/ezTreeKit.ts`）。
 *
 * 灌木几何体保持「索引 + position/normal/uv」属性一致，可直接参与
 * mergeGeometries 分桶合并，不会破坏建筑的 draw call 预算。
 */
import * as THREE from 'three';

/** 随机数发生器：固定种子保证同参数下绿化形态稳定可复现。 */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(size: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('无法创建绿化贴图画布');
  }
  return { canvas, ctx };
}

function colorTexture(canvas: HTMLCanvasElement, repeat = 1): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.anisotropy = 4;
  return texture;
}

function dataTexture(canvas: HTMLCanvasElement, repeat = 1): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.anisotropy = 4;
  return texture;
}

/** 由高度图生成法线贴图（Sobel 梯度，平铺采样保证接缝连续）。 */
function normalFromHeight(height: HTMLCanvasElement, strength: number): THREE.CanvasTexture {
  const size = height.width;
  const source = height.getContext('2d')?.getImageData(0, 0, size, size);
  const { canvas, ctx } = makeCanvas(size);
  const image = ctx.createImageData(size, size);
  const sample = (x: number, y: number): number => {
    if (!source) return 0;
    const xi = (x + size) % size;
    const yi = (y + size) % size;
    return source.data[(yi * size + xi) * 4] / 255;
  };
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (sample(x - 1, y) - sample(x + 1, y)) * strength;
      const dy = (sample(x, y - 1) - sample(x, y + 1)) * strength;
      const length = Math.sqrt(dx * dx + dy * dy + 1);
      const index = (y * size + x) * 4;
      image.data[index] = ((dx / length) * 0.5 + 0.5) * 255;
      image.data[index + 1] = ((dy / length) * 0.5 + 0.5) * 255;
      image.data[index + 2] = ((1 / length) * 0.5 + 0.5) * 255;
      image.data[index + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return dataTexture(canvas, 1);
}

/** 单片叶子剪影：尖叶外形 + 主脉 + 侧脉，透明背景供 alphaTest 裁切。 */
function leafSpriteCanvas(): HTMLCanvasElement {
  const size = 128;
  const { canvas, ctx } = makeCanvas(size);
  ctx.clearRect(0, 0, size, size);
  const cx = size / 2;

  ctx.beginPath();
  ctx.moveTo(cx, 6);
  ctx.bezierCurveTo(size * 0.95, size * 0.28, size * 0.9, size * 0.8, cx, size - 6);
  ctx.bezierCurveTo(size * 0.1, size * 0.8, size * 0.05, size * 0.28, cx, 6);
  ctx.closePath();
  const fill = ctx.createLinearGradient(0, 0, size * 0.75, size);
  fill.addColorStop(0, '#bcd87a');
  fill.addColorStop(0.45, '#7aa845');
  fill.addColorStop(1, '#4a7530');
  ctx.fillStyle = fill;
  ctx.fill();

  ctx.strokeStyle = 'rgba(219,236,176,0.8)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(cx, 12);
  ctx.lineTo(cx, size - 12);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(203,228,158,0.55)';
  ctx.lineWidth = 1.2;
  for (let i = 1; i <= 4; i += 1) {
    const y = 16 + i * 22;
    const dy = 8;
    ctx.beginPath();
    ctx.moveTo(cx, y);
    ctx.quadraticCurveTo(cx - 13, y + dy, cx - 25, y + dy * 1.7);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx, y);
    ctx.quadraticCurveTo(cx + 13, y + dy, cx + 25, y + dy * 1.7);
    ctx.stroke();
  }
  return canvas;
}

/** 叶簇斑驳贴图：深绿底 + 大量深浅叶片叠加，贴在树冠球体上破除塑料感。 */
function canopyCanvas(): HTMLCanvasElement {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size);
  const rnd = mulberry32(778899);
  ctx.fillStyle = '#2c4a24';
  ctx.fillRect(0, 0, size, size);

  const tones = ['#33552a', '#3d6330', '#487438', '#547f3d', '#639144', '#71a04d', '#7fae55'];
  for (let i = 0; i < 620; i += 1) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 3 + rnd() * 9;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rnd() * Math.PI * 2);
    ctx.fillStyle = tones[Math.floor(rnd() * tones.length)];
    ctx.globalAlpha = 0.5 + rnd() * 0.5;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.5, r * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  // 少量受光高光叶，避免整体过暗。
  ctx.globalAlpha = 0.35;
  for (let i = 0; i < 120; i += 1) {
    const x = rnd() * size;
    const y = rnd() * size;
    ctx.fillStyle = '#9dc463';
    ctx.beginPath();
    ctx.ellipse(x, y, 4 + rnd() * 5, 2 + rnd() * 3, rnd() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  return canvas;
}

/** 草坪颜色贴图：修剪条纹 + 密集草叶笔触 + 枯黄斑块。 */
function lawnCanvas(): HTMLCanvasElement {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size);
  const rnd = mulberry32(556677);
  ctx.fillStyle = '#5b8a3c';
  ctx.fillRect(0, 0, size, size);

  // 修剪条纹：明暗交替的宽条带，是真实草坪最直观的特征。
  for (let i = 0; i < size; i += 32) {
    ctx.fillStyle = i % 64 === 0 ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.07)';
    ctx.fillRect(i, 0, 32, size);
  }

  const tones = ['#4c7a31', '#5d8d3e', '#6c9c47', '#7cac52', '#89b95c', '#9dc76a'];
  for (let i = 0; i < 5200; i += 1) {
    const x = rnd() * size;
    const y = rnd() * size;
    ctx.fillStyle = tones[Math.floor(rnd() * tones.length)];
    ctx.globalAlpha = 0.35 + rnd() * 0.45;
    ctx.fillRect(x, y, 1.4 + rnd() * 1.6, 1.4 + rnd() * 2.6);
  }

  // 草叶笔触：短促斜线，形成草地纹理方向感。
  ctx.lineWidth = 1;
  for (let i = 0; i < 900; i += 1) {
    const x = rnd() * size;
    const y = rnd() * size;
    ctx.strokeStyle = rnd() > 0.5 ? 'rgba(150,196,96,0.5)' : 'rgba(58,90,38,0.45)';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rnd() - 0.5) * 4, y - 3 - rnd() * 5);
    ctx.stroke();
  }

  // 枯黄斑块：打破均匀的绿色，增加自然感。
  for (let i = 0; i < 14; i += 1) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 8 + rnd() * 22;
    const patch = ctx.createRadialGradient(x, y, 0, x, y, r);
    patch.addColorStop(0, 'rgba(138,148,78,0.35)');
    patch.addColorStop(1, 'rgba(138,148,78,0)');
    ctx.fillStyle = patch;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  return canvas;
}

/** 草坪高度图：草叶笔触的明暗，用来生成法线贴图的细微起伏。 */
function lawnHeightCanvas(): HTMLCanvasElement {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size);
  const rnd = mulberry32(998877);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 2400; i += 1) {
    const x = rnd() * size;
    const y = rnd() * size;
    ctx.strokeStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.5)';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rnd() - 0.5) * 5, y - 3 - rnd() * 6);
    ctx.stroke();
  }
  return canvas;
}

/** 草坪粗糙度贴图：草叶高光不连续，粗糙度做细碎扰动。 */
function lawnRoughnessCanvas(): HTMLCanvasElement {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size);
  const rnd = mulberry32(112233);
  ctx.fillStyle = '#d8d8d8';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 3200; i += 1) {
    const x = rnd() * size;
    const y = rnd() * size;
    const value = 170 + Math.floor(rnd() * 85);
    ctx.fillStyle = `rgba(${value},${value},${value},0.6)`;
    ctx.fillRect(x, y, 1 + rnd() * 2, 1 + rnd() * 3);
  }
  return canvas;
}

/** 写实灌木材质集合：深/浅树冠 + 叶片卡片。 */
export interface FoliageMaterials {
  canopyDark: THREE.MeshStandardMaterial;
  canopyLight: THREE.MeshStandardMaterial;
  leaf: THREE.MeshStandardMaterial;
}

/** 绿化材质的可选外观参数，由植被资源 config 传入，建筑绿化沿用默认值。 */
export interface FoliageMaterialOptions {
  /** 主色（十六进制），用于给叶簇 / 叶片染色。 */
  tint?: string;
  roughness?: number;
  metalness?: number;
}

/**
 * 程序化草坪垫层材质：颜色 / 法线 / 粗糙度贴图。
 * 作为草地垫层底色，让实例化草叶下方保持实心的绿底，不露基座或屋面板。
 */
export function createLawnMaterial(
  options: FoliageMaterialOptions = {},
): THREE.MeshStandardMaterial {
  const tint = options.tint ? new THREE.Color(options.tint) : null;
  const lawnMap = colorTexture(lawnCanvas(), 1);
  const lawnNormal = normalFromHeight(lawnHeightCanvas(), 2.4);
  const lawnRoughness = dataTexture(lawnRoughnessCanvas(), 1);

  const lawn = new THREE.MeshStandardMaterial({
    map: lawnMap,
    normalMap: lawnNormal,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: lawnRoughness,
    color: tint ? new THREE.Color(tint).multiplyScalar(1.4) : new THREE.Color('#ffffff'),
    roughness: options.roughness ?? 1,
    metalness: options.metalness ?? 0.02,
    envMapIntensity: 0.5,
  });
  lawn.userData.__owned = true;
  lawn.userData.__textures = [lawnMap, lawnNormal, lawnRoughness];
  return lawn;
}

/**
 * 创建一套写实灌木绿化材质（深/浅树冠 + 叶片卡片）。
 *
 * 每个建筑组件实例独立创建，随组件释放（__owned + __textures），
 * 因此不同建筑可以各自持有贴图而不互相影响。
 * 传入 `options.tint` 时在程序贴图之上叠加一层色调，让不同植被资源
 * 呈现各自的绿色调，而不必为每种颜色单独生成一套贴图。
 */
export function createFoliageMaterials(options: FoliageMaterialOptions = {}): FoliageMaterials {
  const tint = options.tint ? new THREE.Color(options.tint) : null;
  const roughness = options.roughness;
  const metalness = options.metalness;
  /** 把基础色与 tint 相乘，保留贴图明暗细节。 */
  const tinted = (base: string): THREE.Color => {
    const color = new THREE.Color(base);
    if (tint) color.multiply(tint).multiplyScalar(1.4);
    return color;
  };
  const canopyTexture = colorTexture(canopyCanvas(), 1);
  const leafTexture = colorTexture(leafSpriteCanvas(), 1);

  const canopyDark = new THREE.MeshStandardMaterial({
    map: canopyTexture,
    color: tinted('#c8d4bc'),
    roughness: roughness ?? 0.92,
    metalness: metalness ?? 0.02,
    flatShading: true,
  });
  canopyDark.userData.__owned = true;
  canopyDark.userData.__textures = [canopyTexture];

  const canopyLight = new THREE.MeshStandardMaterial({
    map: canopyTexture,
    color: tinted('#eef2d6'),
    roughness: roughness ?? 0.88,
    metalness: metalness ?? 0.02,
    flatShading: true,
  });
  canopyLight.userData.__owned = true;
  canopyLight.userData.__textures = [canopyTexture];

  const leaf = new THREE.MeshStandardMaterial({
    map: leafTexture,
    color: tinted('#e8f2d2'),
    roughness: roughness ?? 0.74,
    metalness: metalness ?? 0.02,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
  });
  leaf.userData.__owned = true;
  leaf.userData.__textures = [leafTexture];

  return { canopyDark, canopyLight, leaf };
}

/** 绿化几何目标分桶：按材质分开收集，最后各合并为一个网格。 */
export interface FoliageTarget {
  canopyDark: THREE.BufferGeometry[];
  canopyLight: THREE.BufferGeometry[];
  leaf: THREE.BufferGeometry[];
}

/** 顶点扰动：让低多边形叶簇球呈现自然起伏，而不是光滑圆球。 */
function jitterSphere(geometry: THREE.SphereGeometry, amount: number, rnd: () => number): void {
  const position = geometry.attributes.position as THREE.BufferAttribute;
  const normal = geometry.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < position.count; i += 1) {
    const factor = 1 + (rnd() - 0.5) * amount;
    position.setXYZ(
      i,
      position.getX(i) * factor,
      position.getY(i) * factor,
      position.getZ(i) * factor,
    );
  }
  position.needsUpdate = true;
  normal.needsUpdate = true;
  geometry.computeVertexNormals();
}

/** 单片叶片面片：随机朝向，贴在树冠外壳上形成真实叶缘。 */
function pushLeafCard(
  target: THREE.BufferGeometry[],
  x: number,
  y: number,
  z: number,
  size: number,
  rnd: () => number,
): void {
  const geometry = new THREE.PlaneGeometry(size * 0.78, size);
  geometry.rotateX((rnd() - 0.5) * 1.1);
  geometry.rotateY(rnd() * Math.PI * 2);
  geometry.rotateZ((rnd() - 0.5) * 1.2);
  geometry.translate(x, y, z);
  target.push(geometry);
}

export interface ShrubOptions {
  x: number;
  y: number;
  z: number;
  /** 灌木半径。 */
  radius?: number;
  seed?: number;
  /** 叶片卡片数量，0 表示只保留体块。 */
  cards?: number;
}

/** 写实灌木 / 绿篱单元：3~5 个扰动叶簇球 + 少量叶片卡片。 */
export function pushShrub(target: FoliageTarget, options: ShrubOptions): void {
  const radius = options.radius ?? 0.42;
  const rnd = mulberry32((options.seed ?? 3) * 5717 + 29);
  const { x, y, z } = options;

  const blobs = 4;
  for (let i = 0; i < blobs; i += 1) {
    const angle = (i / blobs) * Math.PI * 2 + rnd() * 0.6;
    const offset = i === 0 ? 0 : radius * (0.42 + rnd() * 0.22);
    const geometry = new THREE.SphereGeometry(radius * (0.62 + rnd() * 0.2), 7, 5);
    jitterSphere(geometry, 0.4, rnd);
    geometry.scale(1.16, 0.82, 1.08);
    geometry.translate(
      x + Math.cos(angle) * offset,
      y + radius * 0.62 + rnd() * radius * 0.18,
      z + Math.sin(angle) * offset,
    );
    if (i % 2 === 0) {
      target.canopyDark.push(geometry);
    } else {
      target.canopyLight.push(geometry);
    }
  }

  const cardCount = options.cards ?? Math.max(4, Math.round(radius * 18));
  for (let i = 0; i < cardCount; i += 1) {
    const u = rnd() * Math.PI * 2;
    const v = Math.acos(1 - 2 * rnd());
    const shell = radius * (0.72 + rnd() * 0.4);
    pushLeafCard(
      target.leaf,
      x + Math.sin(v) * Math.cos(u) * shell,
      y + radius * 0.7 + Math.cos(v) * shell * 0.7,
      z + Math.sin(v) * Math.sin(u) * shell,
      (0.14 + rnd() * 0.1) * (radius / 0.42),
      rnd,
    );
  }
}