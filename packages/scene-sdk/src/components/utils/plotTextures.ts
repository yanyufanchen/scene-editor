/**
 * 标绘工具组件：程序贴图（nodeTexture）生成与预设注册表。
 *
 * 资源 config 中的 `nodeTexture` 指向此处预设 id，由 `kind` 找到对应
 * 贴图工厂；也可在 config 中直接填写 png / asset uri 使用外部贴图。
 */
import * as THREE from 'three';
import { markFlow } from './plotting';

export interface PlotTextureOptions {
  color?: string;
}

/** 程序贴图预设的算法标识。 */
export type NodeTextureKind =
  | 'fenceGradient'
  | 'fenceStripe'
  | 'pipeRadial'
  | 'pipeGradient'
  | 'flowArrow'
  | 'flowChevron';

/** 外部贴图（png / asset uri）已解码图片缓存，避免同一贴图重复请求。 */
const externalImageCache = new Map<string, HTMLImageElement>();

/**
 * 加载外部贴图（config 的 assetsTexture 或直接填写的 png / asset uri）。
 *
 * 每次调用返回独立的纹理对象（可各自设置 repeat 与流动速度），
 * 但共享同一份已解码图片，避免重复网络请求；图片加载完成后自动刷新。
 */
export function loadExternalTexture(uri: string): THREE.Texture {
  const texture = new THREE.Texture();
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;

  const cachedImage = externalImageCache.get(uri);
  if (cachedImage) {
    texture.image = cachedImage;
    texture.needsUpdate = true;
    return texture;
  }

  new THREE.ImageLoader().load(
    uri,
    (image) => {
      externalImageCache.set(uri, image);
      texture.image = image;
      texture.needsUpdate = true;
    },
    undefined,
    (error) => {
      console.error(`外部贴图加载失败: ${uri}`, error);
    },
  );
  return texture;
}

function resolveColor(hex: string, fallback: string): string {
  return /^#[0-9a-f]{6}$/i.test(hex) ? hex : fallback;
}

function canvasTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  // 记录贴图宽高比，组件据此按世界尺寸平铺，避免贴图被压缩或拉伸
  texture.userData.aspect = canvas.width / canvas.height;
  texture.needsUpdate = true;
  return texture;
}

function withAlpha(color: string, alpha: number): string {
  const r = parseInt(color.slice(1, 3), 16);
  const g = parseInt(color.slice(3, 5), 16);
  const b = parseInt(color.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** 依据基准色生成变深（factor<1）或变浅（factor>1）的颜色，返回 #rrggbb。 */
function shadeColor(color: string, factor: number): string {
  const r = parseInt(color.slice(1, 3), 16);
  const g = parseInt(color.slice(3, 5), 16);
  const b = parseInt(color.slice(5, 7), 16);
  const mix = (channel: number): number => {
    const target = factor < 1 ? 0 : 255;
    const t = factor < 1 ? 1 - factor : factor - 1;
    return Math.min(255, Math.max(0, Math.round(channel + (target - channel) * t)));
  };
  const hex = (channel: number): string => mix(channel).toString(16).padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

/**
 * 电子围栏流光渐变纹理：纵向对称渐变，贴图正中央（50% 处）最亮，
 * 亮度与不透明度为 0.8，向上、向下两端衰减到 0.14 并趋近透明。
 *
 * 由于首尾亮度一致，纵向可无缝循环；默认将贴图 50% 处（亮带中心）
 * 对齐围栏中部，再让 offset.y 递减使亮带沿 +Y 方向（由下向上）滚动。
 */
export function createFenceTexture(options: PlotTextureOptions = {}): THREE.CanvasTexture {
  const color = resolveColor(options.color ?? '', '#ff8c42');
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // 纵向对称渐变：中段最亮，上下两端深色且趋近透明
  const gradient = ctx.createLinearGradient(0, size, 0, 0);
  gradient.addColorStop(0, withAlpha(shadeColor(color, 0.35), 0.14));
  gradient.addColorStop(0.25, withAlpha(shadeColor(color, 0.6), 0.35));
  gradient.addColorStop(0.5, withAlpha(shadeColor(color, 1.8), 0.8));
  gradient.addColorStop(0.75, withAlpha(shadeColor(color, 0.6), 0.35));
  gradient.addColorStop(1, withAlpha(shadeColor(color, 0.35), 0.14));
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);

  const texture = canvasTexture(canvas);
  // offset.y 递减使采样窗口上移，亮带视觉上沿 +Y 方向滚动
  markFlow(texture, 'y', -0.3);
  return texture;
}

/**
 * 电子围栏横向条纹纹理：单条横向高亮光带（纵向中心最亮、两端透明），
 * 沿围栏高度方向重复平铺即形成多层红色条纹，配合流动缓慢上移。
 *
 * 光带纵向首尾透明可无缝循环；横向为纯色，沿围栏长度方向拉伸无影响。
 */
export function createFenceStripeTexture(
  options: PlotTextureOptions = {},
): THREE.CanvasTexture {
  const color = resolveColor(options.color ?? '', '#ff1a1a');
  const width = 16;
  const height = 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  // 外层柔和辉光：覆盖光带两侧，模拟发光扩散
  const halo = ctx.createLinearGradient(0, 0, 0, height);
  halo.addColorStop(0, withAlpha(color, 0));
  halo.addColorStop(0.28, withAlpha(color, 0.12));
  halo.addColorStop(0.42, withAlpha(shadeColor(color, 0.9), 0.45));
  halo.addColorStop(0.5, withAlpha(shadeColor(color, 1.5), 0.9));
  halo.addColorStop(0.58, withAlpha(shadeColor(color, 0.9), 0.45));
  halo.addColorStop(0.72, withAlpha(color, 0.12));
  halo.addColorStop(1, withAlpha(color, 0));
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, width, height);

  // 内层高亮芯：窄而亮，叠加后形成条纹中心的强光
  const core = ctx.createLinearGradient(0, 0, 0, height);
  core.addColorStop(0.44, withAlpha(shadeColor(color, 1.4), 0));
  core.addColorStop(0.5, withAlpha(shadeColor(color, 2.2), 0.95));
  core.addColorStop(0.56, withAlpha(shadeColor(color, 1.4), 0));
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = core;
  ctx.fillRect(0, 0, width, height);
  ctx.globalCompositeOperation = 'source-over';

  const texture = canvasTexture(canvas);
  // 递减 offset.y 使条纹沿 +Y 方向（由下向上）缓慢漂移
  markFlow(texture, 'y', -0.18);
  return texture;
}

/** 管道纹理：中心亮、边缘暗的径向渐变，沿管线方向流动形成光脉冲。 */
export function createPipeTexture(options: PlotTextureOptions = {}): THREE.CanvasTexture {
  const color = resolveColor(options.color ?? '', '#7f9bb3');
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const center = size / 2;
  const radius = size / 2;
  const gradient = ctx.createRadialGradient(center, center, 0, center, center, radius);
  gradient.addColorStop(0, shadeColor(color, 1.8));
  gradient.addColorStop(0.35, color);
  gradient.addColorStop(1, shadeColor(color, 0.25));
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);

  const texture = canvasTexture(canvas);
  // 管线几何的 u 沿路线方向，递减 offset.x 使光脉冲沿线路前进
  markFlow(texture, 'x', -0.45);
  return texture;
}

/**
 * 管道流动光带纹理：沿管线长度方向（u）的横向渐变光带。
 *
 * 两端完全透明、中段逐渐变亮、中心最亮，横向首尾透明可无缝重复；
 * 配合沿管线方向的横向重复，形成一列沿线路前进的光脉冲。
 */
export function createPipeGradientTexture(
  options: PlotTextureOptions = {},
): THREE.CanvasTexture {
  const color = resolveColor(options.color ?? '', '#ff4d4f');
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;

  const gradient = ctx.createLinearGradient(0, 0, size, 0);
  gradient.addColorStop(0, withAlpha(shadeColor(color, 0.6), 0));
  gradient.addColorStop(0.22, withAlpha(shadeColor(color, 0.9), 0.35));
  gradient.addColorStop(0.5, withAlpha(shadeColor(color, 1.6), 0.95));
  gradient.addColorStop(0.78, withAlpha(shadeColor(color, 0.9), 0.35));
  gradient.addColorStop(1, withAlpha(shadeColor(color, 0.6), 0));
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, canvas.height);

  const texture = canvasTexture(canvas);
  // 递减 offset.x 使光带沿 +u（线路前进方向）推进
  markFlow(texture, 'x', -0.45);
  return texture;
}

/**
 * 流光路引纹理：径向辉光背景下叠加一枚指向流动方向（路线 v 方向）
 * 的箭头，沿路线重复并向前流动，用于指示方向。
 */
export function createFlowTexture(options: PlotTextureOptions = {}): THREE.CanvasTexture {
  const color = resolveColor(options.color ?? '', '#4fd1ff');
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const center = size / 2;
  const glow = ctx.createRadialGradient(center, center, 0, center, center, size / 2);
  glow.addColorStop(0, withAlpha(color, 0.85));
  glow.addColorStop(0.45, withAlpha(color, 0.3));
  glow.addColorStop(1, withAlpha(color, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);

  // 朝上（+v，即路线前进方向）的箭头
  const tipY = center - 30;
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = color;
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.moveTo(center, tipY);
  ctx.lineTo(center + 24, tipY + 34);
  ctx.lineTo(center + 10, tipY + 34);
  ctx.lineTo(center + 10, tipY + 58);
  ctx.lineTo(center - 10, tipY + 58);
  ctx.lineTo(center - 10, tipY + 34);
  ctx.lineTo(center - 24, tipY + 34);
  ctx.closePath();
  ctx.fill();
  ctx.shadowBlur = 0;

  const texture = canvasTexture(canvas);
  markFlow(texture, 'y', -0.35);
  return texture;
}

/**
 * 流光连续箭头纹理：透明背景上一枚指向流动方向（路线 v 方向）的粗箭头，
 * 沿路线按整数次重复平铺，形成连续箭头指引，并沿路线向前流动。
 *
 * 箭头完全落在贴图内部、上下留白，纵向重复时不会出现接缝。
 */
export function createFlowChevronTexture(
  options: PlotTextureOptions = {},
): THREE.CanvasTexture {
  const color = resolveColor(options.color ?? '', '#ff1a1a');
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // 顶点朝上（+v，即路线前进方向），两臂向下张开成「>」形；
  // 用填充多边形绘制，边缘锐利且不会因描边斜接而溢出贴图边界
  const center = size / 2;
  const halfWidth = 26;
  const halfHeight = 30;
  const thickness = 15;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(center - halfWidth, center + halfHeight);
  ctx.lineTo(center, center - halfHeight);
  ctx.lineTo(center + halfWidth, center + halfHeight);
  ctx.lineTo(center + halfWidth - thickness, center + halfHeight);
  ctx.lineTo(center, center - halfHeight + thickness * (2 * halfHeight / halfWidth));
  ctx.lineTo(center - halfWidth + thickness, center + halfHeight);
  ctx.closePath();
  ctx.fill();

  const texture = canvasTexture(canvas);
  markFlow(texture, 'y', -0.6);
  return texture;
}

/** 程序贴图工厂注册表：`kind` → 贴图生成函数。 */
export const NODE_TEXTURE_FACTORIES: Record<
  NodeTextureKind,
  (options?: PlotTextureOptions) => THREE.CanvasTexture
> = {
  fenceGradient: createFenceTexture,
  fenceStripe: createFenceStripeTexture,
  pipeRadial: createPipeTexture,
  pipeGradient: createPipeGradientTexture,
  flowArrow: createFlowTexture,
  flowChevron: createFlowChevronTexture,
};

/** 依据 `kind` 生成程序贴图，未登记的 kind 返回 null。 */
export function createNodeTexture(
  kind: string,
  options: PlotTextureOptions = {},
): THREE.CanvasTexture | null {
  const factory = NODE_TEXTURE_FACTORIES[kind as NodeTextureKind];
  return factory ? factory(options) : null;
}