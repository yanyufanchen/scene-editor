/**
 * 家具程序化 PBR 贴图生成器。
 *
 * 家具（躺椅 / 柜台 / 汽车）过去用纯色材质，近看缺乏表面细节。
 * 这里为不同表面类型提供程序化「颜色 / 粗糙度 / 法线」三件套贴图：
 * 木纹、编织织物、皮革、金属拉丝、石材与橡胶，使家具在 PBR 光照下
 * 呈现真实的高光、反射与凹凸变化。
 *
 * 三张贴图使用同一套绘制流程并共享平铺次数，构建组件时写入 UV 即可
 * 让同一材质适用于不同尺寸的家具部件而不拉伸变形。
 */
import * as THREE from 'three';

/** 一套家具 PBR 贴图：颜色 + 粗糙度 + 法线。 */
export interface FurnitureTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  dispose(): void;
}

function clampByte(value: number): number {
  return Math.min(255, Math.max(0, Math.round(value)));
}

/** 调整十六进制颜色明度：factor > 1 变亮，< 1 变暗，返回六位十六进制。 */
function shade(hex: string, factor: number): string {
  const value = hex.replace('#', '');
  const full =
    value.length === 3
      ? value
          .split('')
          .map((char) => char + char)
          .join('')
      : value.padEnd(6, '0');
  const channels = [0, 2, 4].map((offset) =>
    clampByte(parseInt(full.slice(offset, offset + 2), 16) * factor),
  );
  return `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}

/** 固定种子随机数发生器，保证同参数下纹理稳定可复现。 */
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

function makeCanvas(size: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('无法创建家具贴图画布');
  }
  return { canvas, ctx };
}

function colorTexture(canvas: HTMLCanvasElement, repeat: number): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.anisotropy = 4;
  return texture;
}

function dataTexture(canvas: HTMLCanvasElement, repeat: number): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.anisotropy = 4;
  return texture;
}

/** 由高度图生成法线贴图（Sobel 梯度，平铺采样保证接缝连续）。 */
function normalFromHeight(
  height: HTMLCanvasElement,
  strength: number,
  repeat: number,
): THREE.CanvasTexture {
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
  return dataTexture(canvas, repeat);
}

interface TextureContext {
  size: number;
  color: CanvasRenderingContext2D;
  rough: CanvasRenderingContext2D;
  height: CanvasRenderingContext2D;
  repeat: number;
  normalStrength: number;
  pack(): FurnitureTextureSet;
}

/** 建立三张画布并返回绘制上下文与打包函数。 */
function createTextureContext(
  size: number,
  repeat: number,
  normalStrength: number,
): TextureContext {
  const colorCanvas = makeCanvas(size);
  const roughCanvas = makeCanvas(size);
  const heightCanvas = makeCanvas(size);
  const color = colorCanvas.ctx;
  const rough = roughCanvas.ctx;
  const height = heightCanvas.ctx;
  // 三张图统一灰色底，避免透明区域导致贴图发黑。
  color.fillStyle = '#808080';
  color.fillRect(0, 0, size, size);
  rough.fillStyle = '#808080';
  rough.fillRect(0, 0, size, size);
  height.fillStyle = '#808080';
  height.fillRect(0, 0, size, size);
  return {
    size,
    color,
    rough,
    height,
    repeat,
    normalStrength,
    pack(): FurnitureTextureSet {
      const map = colorTexture(colorCanvas.canvas, repeat);
      const roughnessMap = dataTexture(roughCanvas.canvas, repeat);
      const normalMap = normalFromHeight(heightCanvas.canvas, normalStrength, repeat);
      return {
        map,
        roughnessMap,
        normalMap,
        dispose(): void {
          map.dispose();
          roughnessMap.dispose();
          normalMap.dispose();
        },
      };
    },
  };
}

function rgba(hex: string, alpha = 1): string {
  const value = hex.replace('#', '');
  const full =
    value.length === 3
      ? value
          .split('')
          .map((char) => char + char)
          .join('')
      : value.padEnd(6, '0');
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** 木纹：横向纤维 + 随机年轮曲线，粗糙度与高度随纹路起伏。 */
export function woodTextureSet(
  base: string,
  grain: string,
  repeat = 1,
  seed = 7,
): FurnitureTextureSet {
  const ctx = createTextureContext(256, repeat, 1.6);
  const rand = mulberry32(seed);
  const { size } = ctx;

  ctx.color.fillStyle = base;
  ctx.color.fillRect(0, 0, size, size);
  ctx.rough.fillStyle = '#b0b0b0';
  ctx.rough.fillRect(0, 0, size, size);
  ctx.height.fillStyle = '#8a8a8a';
  ctx.height.fillRect(0, 0, size, size);

  // 多条纵向波纹模拟木纹年轮，横向延展的渐变营造纤维质感。
  for (let i = 0; i < 22; i += 1) {
    const baseY = rand() * size;
    const width = 2 + rand() * 6;
    const amp = 4 + rand() * 14;
    const dark = rand() > 0.5;
    ctx.color.beginPath();
    ctx.height.beginPath();
    for (let x = 0; x <= size; x += 4) {
      const y = baseY + Math.sin((x / size) * Math.PI * 3 + i) * amp;
      if (x === 0) {
        ctx.color.moveTo(x, y);
        ctx.height.moveTo(x, y);
      } else {
        ctx.color.lineTo(x, y);
        ctx.height.lineTo(x, y);
      }
    }
    ctx.color.strokeStyle = rgba(dark ? grain : shade(base, 0.92), 0.35);
    ctx.color.lineWidth = width;
    ctx.color.stroke();
    ctx.height.strokeStyle = dark ? '#5f5f5f' : '#9a9a9a';
    ctx.height.lineWidth = width;
    ctx.height.stroke();
  }

  // 细密纤维噪点，增强木材颗粒感。
  for (let i = 0; i < 900; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    const gray = 150 + Math.floor(rand() * 60);
    ctx.color.fillStyle = rgba(shade(base, gray / 255), 0.12);
    ctx.color.fillRect(x, y, 1 + rand() * 2, 1);
    ctx.rough.fillStyle = `rgb(${gray}, ${gray}, ${gray})`;
    ctx.rough.fillRect(x, y, 1, 1);
  }

  return ctx.pack();
}

/** 编织织物：经纬交错的网格 + 斜纹，用于躺椅座面与靠背。 */
export function wovenTextureSet(
  base: string,
  shadow: string,
  repeat = 1,
  seed = 11,
): FurnitureTextureSet {
  const ctx = createTextureContext(256, repeat, 1.3);
  const rand = mulberry32(seed);
  const { size } = ctx;
  const cell = 20;

  ctx.color.fillStyle = base;
  ctx.color.fillRect(0, 0, size, size);
  ctx.rough.fillStyle = '#a5a5a5';
  ctx.rough.fillRect(0, 0, size, size);
  ctx.height.fillStyle = '#8a8a8a';
  ctx.height.fillRect(0, 0, size, size);

  // 经纬织线：水平与垂直方向的深色阴影线。
  for (let p = 0; p < size; p += cell) {
    ctx.color.fillStyle = rgba(shadow, 0.55);
    ctx.color.fillRect(0, p, size, 3);
    ctx.color.fillRect(p, 0, 3, size);
    ctx.rough.fillStyle = '#6e6e6e';
    ctx.rough.fillRect(0, p, size, 3);
    ctx.rough.fillRect(p, 0, 3, size);
    ctx.height.fillStyle = '#5c5c5c';
    ctx.height.fillRect(0, p, size, 3);
    ctx.height.fillRect(p, 0, 3, size);
  }

  // 每格内 45° 斜纹，形成藤编/织物的真实起伏。
  ctx.color.strokeStyle = rgba(shadow, 0.3);
  ctx.color.lineWidth = 1.5;
  ctx.height.strokeStyle = '#7a7a7a';
  ctx.height.lineWidth = 1.5;
  for (let gy = 0; gy < size; gy += cell) {
    for (let gx = 0; gx < size; gx += cell) {
      ctx.color.beginPath();
      ctx.height.beginPath();
      for (let d = -cell; d <= cell; d += 4) {
        const x = gx + d;
        const y = gy + cell - d;
        if (d === -cell) {
          ctx.color.moveTo(x, y);
          ctx.height.moveTo(x, y);
        } else {
          ctx.color.lineTo(x, y);
          ctx.height.lineTo(x, y);
        }
      }
      ctx.color.stroke();
      ctx.height.stroke();
    }
  }

  // 少量纤维噪点。
  for (let i = 0; i < 600; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.color.fillStyle = rgba(shade(base, 0.9), 0.15);
    ctx.color.fillRect(x, y, 1, 1);
  }

  return ctx.pack();
}

/** 皮革：细腻颗粒 + 随机毛孔斑点，用于软包表面。 */
export function leatherTextureSet(
  base: string,
  repeat = 1,
  seed = 19,
): FurnitureTextureSet {
  const ctx = createTextureContext(256, repeat, 1.1);
  const rand = mulberry32(seed);
  const { size } = ctx;

  ctx.color.fillStyle = base;
  ctx.color.fillRect(0, 0, size, size);
  ctx.rough.fillStyle = '#9a9a9a';
  ctx.rough.fillRect(0, 0, size, size);
  ctx.height.fillStyle = '#8a8a8a';
  ctx.height.fillRect(0, 0, size, size);

  // 毛孔斑点：深浅不一的细密圆点。
  for (let i = 0; i < 1400; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.5 + rand() * 1.4;
    const dark = rand() > 0.5;
    ctx.color.fillStyle = rgba(dark ? shade(base, 0.82) : shade(base, 1.12), 0.35);
    ctx.color.beginPath();
    ctx.color.arc(x, y, r, 0, Math.PI * 2);
    ctx.color.fill();
    ctx.height.fillStyle = dark ? '#6d6d6d' : '#a0a0a0';
    ctx.height.beginPath();
    ctx.height.arc(x, y, r, 0, Math.PI * 2);
    ctx.height.fill();
  }

  return ctx.pack();
}

/** 金属拉丝：横向细密明暗条纹，用于不锈钢台面、金属边框与轮毂。 */
export function brushedMetalTextureSet(
  base: string,
  repeat = 1,
  seed = 23,
): FurnitureTextureSet {
  const ctx = createTextureContext(256, repeat, 0.9);
  const rand = mulberry32(seed);
  const { size } = ctx;

  ctx.color.fillStyle = base;
  ctx.color.fillRect(0, 0, size, size);
  ctx.rough.fillStyle = '#4d4d4d';
  ctx.rough.fillRect(0, 0, size, size);
  ctx.height.fillStyle = '#8a8a8a';
  ctx.height.fillRect(0, 0, size, size);

  // 横向拉丝细线。
  for (let y = 0; y < size; y += 1) {
    const wave = Math.sin(y * 0.6) * 18 + rand() * 10;
    const bright = clampByte(128 + wave);
    ctx.color.fillStyle = rgba(shade(base, bright / 128), 0.5);
    ctx.color.fillRect(0, y, size, 1);
    ctx.rough.fillStyle = `rgb(${clampByte(bright + 20)}, ${clampByte(bright + 20)}, ${clampByte(bright + 20)})`;
    ctx.rough.fillRect(0, y, size, 1);
    ctx.height.fillStyle = `rgb(${clampByte(120 + wave)}, ${clampByte(120 + wave)}, ${clampByte(120 + wave)})`;
    ctx.height.fillRect(0, y, size, 1);
  }

  return ctx.pack();
}

/** 石材 / 大理石：分形静脉 + 噪点，用于柜台台面。 */
export function stoneTextureSet(
  base: string,
  vein: string,
  repeat = 1,
  seed = 29,
): FurnitureTextureSet {
  const ctx = createTextureContext(256, repeat, 1.0);
  const rand = mulberry32(seed);
  const { size } = ctx;

  ctx.color.fillStyle = base;
  ctx.color.fillRect(0, 0, size, size);
  ctx.rough.fillStyle = '#5a5a5a';
  ctx.rough.fillRect(0, 0, size, size);
  ctx.height.fillStyle = '#8a8a8a';
  ctx.height.fillRect(0, 0, size, size);

  // 静脉：沿对角蜿蜒的贝塞尔曲线，粗细随机。
  for (let i = 0; i < 10; i += 1) {
    const startY = rand() * size;
    const midY = rand() * size;
    const endY = rand() * size;
    const width = 1 + rand() * 3;
    ctx.color.beginPath();
    ctx.color.moveTo(0, startY);
    ctx.color.bezierCurveTo(size * 0.33, midY, size * 0.66, midY + (rand() - 0.5) * 60, size, endY);
    ctx.color.strokeStyle = rgba(vein, 0.35);
    ctx.color.lineWidth = width;
    ctx.color.stroke();
    ctx.height.beginPath();
    ctx.height.moveTo(0, startY);
    ctx.height.bezierCurveTo(size * 0.33, midY, size * 0.66, midY + (rand() - 0.5) * 60, size, endY);
    ctx.height.strokeStyle = '#6f6f6f';
    ctx.height.lineWidth = width;
    ctx.height.stroke();
  }

  // 石材颗粒噪点。
  for (let i = 0; i < 2000; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    const dark = rand() > 0.5;
    ctx.color.fillStyle = rgba(dark ? shade(base, 0.9) : shade(base, 1.08), 0.18);
    ctx.color.fillRect(x, y, 1, 1);
  }

  return ctx.pack();
}

/** 橡胶：均匀哑光颗粒 + 细噪点，用于轮胎。 */
export function rubberTextureSet(seed = 31): FurnitureTextureSet {
  const ctx = createTextureContext(256, 1, 0.7);
  const rand = mulberry32(seed);
  const { size } = ctx;

  ctx.color.fillStyle = '#1a1c1e';
  ctx.color.fillRect(0, 0, size, size);
  ctx.rough.fillStyle = '#dcdcdc';
  ctx.rough.fillRect(0, 0, size, size);
  ctx.height.fillStyle = '#8a8a8a';
  ctx.height.fillRect(0, 0, size, size);

  for (let i = 0; i < 1600; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    const gray = 24 + Math.floor(rand() * 28);
    ctx.color.fillStyle = `rgb(${gray}, ${gray}, ${gray})`;
    ctx.color.fillRect(x, y, 1 + rand() * 2, 1);
    ctx.height.fillStyle = `rgb(${120 + Math.floor(rand() * 30)}, ${120 + Math.floor(rand() * 30)}, ${120 + Math.floor(rand() * 30)})`;
    ctx.height.fillRect(x, y, 1, 1);
  }

  return ctx.pack();
}