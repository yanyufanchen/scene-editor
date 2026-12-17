/**
 * 建筑立面程序化 PBR 贴图生成器。
 *
 * 一张立面贴图由「开间 × 层」的规则网格构成：每个单元绘制深灰壁柱、
 * 浅灰墙板、横向楼板带与大面玻璃窗，并按同一套绘制流程同时产出
 * 颜色贴图（map）、粗糙度贴图（roughnessMap）与法线贴图（normalMap），
 * 使玻璃、金属窗框与涂装墙面在同一材质内呈现不同的反射与凹凸。
 *
 * 贴图使用 RepeatWrapping 平铺，构建组件时把平铺次数写入 UV，
 * 因此同一材质可用于不同尺寸的立面而不会拉伸变形。
 */
import * as THREE from 'three';

/** 立面单元（一个开间 × 一层）的贴图像素尺寸。 */
const CELL_SIZE = 192;

/** 立面贴图默认横向覆盖的开间数。 */
export const FACADE_BAYS_PER_TILE = 2;

/** 立面风格：整面玻璃窗 / 带封闭玻璃阳台 / 新古典壁柱矩阵窗 / 真石漆大板宽缝 / 金属板条形窗 / 模块化饰面板 / 竖向波纹板。 */
export type FacadePattern =
  | 'glassGrid'
  | 'closedBalcony'
  | 'classicalPilaster'
  | 'stoneSlab'
  | 'metalPanel'
  | 'panelModule'
  | 'corrugatedMetal';

export interface FacadeTextureOptions {
  /** 浅灰墙板色（主体外墙）。 */
  wallColor?: string;
  /** 深灰装饰色（壁柱、楼板带、压顶）。 */
  accentColor?: string;
  /** 玻璃基色。 */
  glassColor?: string;
  /** 深色窗框色（新古典风格使用）。 */
  frameColor?: string;
  /** 单张贴图横向覆盖的开间数。 */
  bays?: number;
  /** 单张贴图纵向覆盖的层数。 */
  floors?: number;
  /** 窗墙比（0.4~0.95），玻璃占开间净宽的比例。 */
  windowRatio?: number;
  /** 立面风格。 */
  pattern?: FacadePattern;
}

export interface FacadeTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  /** 贴图横向覆盖的开间数。 */
  bays: number;
  /** 贴图纵向覆盖的层数。 */
  floors: number;
  /** 释放三张贴图。 */
  dispose(): void;
}

interface FacadePalette {
  wall: string;
  accent: string;
  glass: string;
  mullion: string;
}

type Canvas3D = {
  color: CanvasRenderingContext2D;
  roughness: CanvasRenderingContext2D;
  height: CanvasRenderingContext2D;
};

function clampByte(value: number): number {
  return Math.min(255, Math.max(0, Math.round(value)));
}

/** 调整十六进制颜色的明度：factor > 1 变亮，< 1 变暗。 */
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
  return `rgb(${channels[0]}, ${channels[1]}, ${channels[2]})`;
}

function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function createContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('无法创建立面贴图绘制上下文');
  }
  return context;
}

function fillRect(
  context: CanvasRenderingContext2D,
  style: string | CanvasGradient,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  context.fillStyle = style;
  context.fillRect(x, y, width, height);
}

/**
 * 同时写入颜色、粗糙度与高度三张画布，保证三者像素位置严格对齐。
 * 粗糙度与高度使用灰度值（0~255）。
 */
function fillSurface(
  canvases: Canvas3D,
  style: string | CanvasGradient,
  roughness: number,
  height: number,
  x: number,
  y: number,
  width: number,
  height_: number,
): void {
  fillRect(canvases.color, style, x, y, width, height_);
  fillRect(canvases.roughness, `rgb(${roughness}, ${roughness}, ${roughness})`, x, y, width, height_);
  fillRect(canvases.height, `rgb(${height}, ${height}, ${height})`, x, y, width, height_);
}

function drawFacadeCell(
  canvases: Canvas3D,
  palette: FacadePalette,
  originX: number,
  originY: number,
  size: number,
  windowRatio: number,
  pattern: FacadePattern,
): void {
  const x = originX;
  const y = originY;
  const w = size;
  const h = size;

  const pier = w * 0.11;
  const band = h * 0.12;
  const sill = h * 0.06;
  const gap = w * 0.02;

  fillSurface(canvases, palette.wall, 214, 140, x, y, w, h);

  fillSurface(canvases, palette.accent, 196, 178, x, y, pier, h);
  fillSurface(canvases, palette.accent, 196, 178, x + w - pier, y, pier, h);

  fillSurface(canvases, palette.accent, 192, 212, x, y, w, band);
  fillSurface(canvases, shade(palette.accent, 0.55), 210, 216, x, y + band, w, Math.max(2, h * 0.012));

  const winX = x + pier + gap;
  const winY = y + band + gap;
  const winW = w - 2 * (pier + gap);
  const winH = h - band - sill - gap * 2;

  const glassW = winW * windowRatio;
  const glassX = winX + (winW - glassW) / 2;

  const glassGradient = canvases.color.createLinearGradient(glassX, winY, glassX + glassW, winY + winH);
  glassGradient.addColorStop(0, shade(palette.glass, 1.52));
  glassGradient.addColorStop(0.35, shade(palette.glass, 1.16));
  glassGradient.addColorStop(0.62, shade(palette.glass, 0.92));
  glassGradient.addColorStop(1, shade(palette.glass, 0.66));
  fillSurface(canvases, glassGradient, 26, 40, glassX, winY, glassW, winH);

  const mullionWidth = Math.max(2, w * 0.012);
  for (let index = 1; index <= 2; index += 1) {
    const mullionX = glassX + (glassW * index) / 3 - mullionWidth / 2;
    fillSurface(canvases, palette.mullion, 88, 190, mullionX, winY, mullionWidth, winH);
  }
  for (let index = 1; index <= 2; index += 1) {
    const mullionY = winY + (winH * index) / 3 - mullionWidth / 2;
    fillSurface(canvases, palette.mullion, 88, 190, glassX, mullionY, glassW, mullionWidth);
  }

  if (pattern === 'closedBalcony') {
    const railHeight = winH * 0.34;
    const railY = winY + winH - railHeight;
    const railGradient = canvases.color.createLinearGradient(glassX, railY, glassX + glassW, railY + railHeight);
    railGradient.addColorStop(0, shade(palette.glass, 1.32));
    railGradient.addColorStop(1, shade(palette.glass, 0.78));
    fillSurface(canvases, railGradient, 30, 42, glassX, railY, glassW, railHeight);
    fillSurface(canvases, palette.mullion, 82, 196, glassX, railY, glassW, Math.max(2, railHeight * 0.1));
    for (let index = 1; index <= 3; index += 1) {
      const railX = glassX + (glassW * index) / 4 - 1;
      fillSurface(canvases, palette.mullion, 96, 194, railX, railY, Math.max(2, railHeight * 0.06), railHeight);
    }
  }
}

/** 简化新古典立面单元：竖向壁柱 + 对称矩阵窗 + 层间檐口线脚。 */
function drawClassicalFacadeCell(
  canvases: Canvas3D,
  palette: FacadePalette,
  originX: number,
  originY: number,
  size: number,
  windowRatio: number,
): void {
  const x = originX;
  const y = originY;
  const w = size;
  const h = size;

  const pier = w * 0.16;
  const band = h * 0.1;
  const sill = h * 0.05;

  // 米色真石漆主体墙面
  fillSurface(canvases, palette.wall, 208, 130, x, y, w, h);

  // 竖向壁柱（左右对称，微亮于墙面呈现浮雕感）
  const pilaster = shade(palette.wall, 1.05);
  fillSurface(canvases, pilaster, 198, 150, x, y, pier, h);
  fillSurface(canvases, pilaster, 198, 150, x + w - pier, y, pier, h);

  // 壁柱简化柱头 / 柱础（弱化雕花，仅以明暗区分）
  const capShade = shade(palette.wall, 1.12);
  const capH = h * 0.055;
  fillSurface(canvases, capShade, 192, 176, x, y + band, pier, capH);
  fillSurface(canvases, capShade, 192, 176, x + w - pier, y + band, pier, capH);
  fillSurface(canvases, capShade, 192, 176, x, y + h - sill - capH, pier, capH);
  fillSurface(canvases, capShade, 192, 176, x + w - pier, y + h - sill - capH, pier, capH);

  // 层间檐口线脚与阴影线
  fillSurface(canvases, palette.accent, 190, 204, x, y, w, band);
  fillSurface(canvases, shade(palette.accent, 0.6), 208, 212, x, y + band, w, Math.max(2, h * 0.014));

  // 窗洞：深色窗框 + 居中对称玻璃
  const margin = pier + w * 0.04;
  const winX = x + margin;
  const winY = y + band + h * 0.03;
  const winW = w - margin * 2;
  const winH = h - band - sill - h * 0.06;
  fillSurface(canvases, palette.mullion, 92, 184, winX, winY, winW, winH);

  const frame = Math.max(2, w * 0.02);
  const glassW = (winW - frame * 2) * windowRatio;
  const glassH = winH - frame * 2;
  const glassX = winX + frame + (winW - frame * 2 - glassW) / 2;
  const glassY = winY + frame;
  const glassGradient = canvases.color.createLinearGradient(glassX, glassY, glassX + glassW, glassY + glassH);
  glassGradient.addColorStop(0, shade(palette.glass, 1.45));
  glassGradient.addColorStop(0.4, shade(palette.glass, 1.06));
  glassGradient.addColorStop(0.72, shade(palette.glass, 0.9));
  glassGradient.addColorStop(1, shade(palette.glass, 0.62));
  fillSurface(canvases, glassGradient, 30, 44, glassX, glassY, glassW, glassH);

  // 窗扇分格：中央竖挺 + 中部横挺，形成对称矩阵窗格
  const mullionW = Math.max(2, w * 0.014);
  fillSurface(canvases, palette.mullion, 86, 190, glassX + glassW / 2 - mullionW / 2, glassY, mullionW, glassH);
  fillSurface(canvases, palette.mullion, 86, 190, glassX, glassY + glassH / 2 - mullionW / 2, glassW, mullionW);

  // 窗台
  fillSurface(canvases, shade(palette.wall, 1.1), 200, 178, winX - frame, y + h - sill, winW + frame * 2, sill);
}

/**
 * 米黄真石漆 + 仿大板瓷砖宽缝立面单元。
 *
 * 墙面为真石漆拉毛质感（横向细纹微明暗），板缝按开间与层高划分：
 * 缝在单元格四边各画一半，平铺后拼成完整的宽凹槽，形成大板分格。
 */
function drawStoneSlabFacadeCell(
  canvases: Canvas3D,
  palette: FacadePalette,
  originX: number,
  originY: number,
  size: number,
  windowRatio: number,
): void {
  const x = originX;
  const y = originY;
  const w = size;
  const h = size;

  fillSurface(canvases, palette.wall, 214, 150, x, y, w, h);

  const strokeCount = 14;
  for (let row = 0; row < strokeCount; row += 1) {
    const lineY = y + (h * (row + 0.5)) / strokeCount;
    fillSurface(
      canvases,
      shade(palette.wall, row % 2 === 0 ? 0.985 : 1.012),
      212,
      152,
      x,
      lineY,
      w,
      Math.max(1, h / (strokeCount * 4)),
    );
  }

  const winW = w * Math.min(0.84, Math.max(0.5, windowRatio));
  const winH = h * 0.62;
  const winX = x + (w - winW) / 2;
  const winY = y + h * 0.2;
  const frame = Math.max(3, w * 0.02);

  fillSurface(
    canvases,
    palette.mullion,
    92,
    184,
    winX - frame,
    winY - frame,
    winW + frame * 2,
    winH + frame * 2,
  );

  const glassGradient = canvases.color.createLinearGradient(winX, winY, winX + winW, winY + winH);
  glassGradient.addColorStop(0, shade(palette.glass, 1.5));
  glassGradient.addColorStop(0.36, shade(palette.glass, 1.1));
  glassGradient.addColorStop(0.7, shade(palette.glass, 0.92));
  glassGradient.addColorStop(1, shade(palette.glass, 0.64));
  fillSurface(canvases, glassGradient, 30, 44, winX, winY, winW, winH);

  const mullionW = Math.max(2, w * 0.012);
  for (let index = 1; index <= 2; index += 1) {
    const mullionX = winX + (winW * index) / 3 - mullionW / 2;
    fillSurface(canvases, palette.mullion, 86, 190, mullionX, winY, mullionW, winH);
  }
  const transomY = winY + winH * 0.74;
  fillSurface(canvases, palette.mullion, 86, 190, winX, transomY, winW, mullionW);

  fillSurface(
    canvases,
    shade(palette.wall, 1.12),
    196,
    176,
    winX - frame - 2,
    winY + winH + frame,
    winW + frame * 2 + 4,
    Math.max(3, h * 0.022),
  );

  const seam = Math.max(4, Math.round(w * 0.03));
  const half = seam / 2;
  const seamColor = shade(palette.wall, 0.9);
  const seamShadow = shade(palette.wall, 0.8);
  fillSurface(canvases, seamColor, 226, 96, x, y, half, h);
  fillSurface(canvases, seamColor, 226, 96, x + w - half, y, half, h);
  fillSurface(canvases, seamColor, 226, 96, x, y, w, half);
  fillSurface(canvases, seamColor, 226, 96, x, y + h - half, w, half);
  fillSurface(canvases, seamShadow, 228, 84, x + half / 2, y, Math.max(1, half * 0.35), h);
  fillSurface(canvases, seamShadow, 228, 84, x + w - half / 2, y, Math.max(1, half * 0.35), h);
  fillSurface(canvases, seamShadow, 228, 84, x, y + half / 2, w, Math.max(1, half * 0.35));
  fillSurface(canvases, seamShadow, 228, 84, x, y + h - half / 2, w, Math.max(1, half * 0.35));
}

/**
 * 拉丝金属板 + 横向条形窗立面。
 *
 * 每个单元格 = 一个开间 × 一层：
 *  - 底色为低粗糙度金属板，表面叠加竖向拉丝明暗细纹；
 *  - 上部约 38% 为深色条形玻璃窗，低粗糙度并带冷色渐变反光；
 *  - 窗带被一根竖梃分成两半，窗下沿一道亮色金属压顶；
 *  - 单元格四边各画半缝，平铺后拼成完整板缝，与模型上的真实凹槽对齐。
 */
function drawMetalPanelFacadeCell(
  canvases: Canvas3D,
  palette: FacadePalette,
  originX: number,
  originY: number,
  size: number,
  windowRatio: number,
): void {
  const x = originX;
  const y = originY;
  const w = size;
  const h = size;

  fillSurface(canvases, palette.wall, 78, 128, x, y, w, h);

  const brushCount = 26;
  for (let index = 0; index < brushCount; index += 1) {
    const lineX = x + (w * (index + 0.5)) / brushCount;
    const factor = index % 3 === 0 ? 1.06 : index % 3 === 1 ? 0.96 : 1;
    fillSurface(
      canvases,
      shade(palette.wall, factor),
      70 + (index % 5) * 4,
      132,
      lineX,
      y,
      Math.max(1, w / (brushCount * 2.4)),
      h,
    );
  }

  const winInsetX = w * 0.045;
  const winW = w - winInsetX * 2;
  const winH = h * 0.38 * Math.max(0.5, windowRatio / 0.78);
  const winX = x + winInsetX;
  const winY = y + h * 0.09;

  fillSurface(canvases, palette.accent, 96, 176, winX - 3, winY - 3, winW + 6, winH + 6);

  const glassGradient = canvases.color.createLinearGradient(
    winX,
    winY,
    winX + winW,
    winY + winH,
  );
  glassGradient.addColorStop(0, shade(palette.glass, 1.55));
  glassGradient.addColorStop(0.45, shade(palette.glass, 0.92));
  glassGradient.addColorStop(1, shade(palette.glass, 1.22));
  fillSurface(canvases, glassGradient, 34, 96, winX, winY, winW, winH);

  const mullionW = Math.max(3, w * 0.02);
  fillSurface(canvases, palette.mullion, 92, 168, x + w / 2 - mullionW / 2, winY, mullionW, winH);

  const transomY = winY + winH * 0.66;
  fillSurface(canvases, palette.mullion, 92, 168, winX, transomY, winW, Math.max(2, w * 0.008));

  fillSurface(
    canvases,
    shade(palette.wall, 1.18),
    58,
    152,
    winX,
    winY + winH + 3,
    winW,
    Math.max(3, h * 0.02),
  );

  const seam = Math.max(4, Math.round(w * 0.026));
  const half = seam / 2;
  const seamColor = shade(palette.wall, 0.82);
  const seamShadow = shade(palette.wall, 0.6);
  fillSurface(canvases, seamColor, 118, 92, x, y, half, h);
  fillSurface(canvases, seamColor, 118, 92, x + w - half, y, half, h);
  fillSurface(canvases, seamColor, 118, 92, x, y, w, half);
  fillSurface(canvases, seamColor, 118, 92, x, y + h - half, w, half);
  fillSurface(canvases, seamShadow, 126, 72, x + half / 2, y, Math.max(1, half * 0.3), h);
  fillSurface(canvases, seamShadow, 126, 72, x + w - half / 2, y, Math.max(1, half * 0.3), h);
  fillSurface(canvases, seamShadow, 126, 72, x, y + half / 2, w, Math.max(1, half * 0.3));
  fillSurface(canvases, seamShadow, 126, 72, x, y + h - half / 2, w, Math.max(1, half * 0.3));
}

/**
 * 浅金色模块化拼接饰面板立面。
 *
 * 每个单元格 = 一个开间 × 一层：
 *  - 底色为半哑光金属饰面板，单元格内再切成 2×2 模块小板块；
 *  - 每块板带左上高光、右下阴影，形成轻微的板缝浮雕感；
 *  - 底部为深色金属层间压条，与模型上的楼层线脚对齐；
 *  - 板与板之间留细缝，平铺后拼成完整的模块化分格。
 */
function drawModulePanelFacadeCell(
  canvases: Canvas3D,
  palette: FacadePalette,
  originX: number,
  originY: number,
  size: number,
  _windowRatio: number,
): void {
  const x = originX;
  const y = originY;
  const w = size;
  const h = size;

  fillSurface(canvases, palette.wall, 118, 164, x, y, w, h);

  const bandH = Math.max(4, Math.round(h * 0.05));
  const panelAreaH = h - bandH;
  const cols = 2;
  const rows = 2;
  const gap = Math.max(3, Math.round(w * 0.013));
  const panelW = (w - gap * (cols + 1)) / cols;
  const panelH = (panelAreaH - gap * (rows + 1)) / rows;

  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const px = x + gap + col * (panelW + gap);
      const py = y + gap + row * (panelH + gap);
      const factor = 0.965 + ((row * cols + col) % 3) * 0.024;
      fillSurface(canvases, shade(palette.wall, factor), 104, 196, px, py, panelW, panelH);

      const edgeX = Math.max(2, Math.round(panelW * 0.03));
      const edgeY = Math.max(2, Math.round(panelH * 0.035));
      fillSurface(canvases, shade(palette.wall, 1.18), 92, 226, px, py, panelW, edgeY);
      fillSurface(canvases, shade(palette.wall, 1.1), 96, 218, px, py, edgeX, panelH);
      fillSurface(
        canvases,
        shade(palette.wall, 0.8),
        132,
        146,
        px,
        py + panelH - edgeY,
        panelW,
        edgeY,
      );
      fillSurface(
        canvases,
        shade(palette.wall, 0.86),
        126,
        156,
        px + panelW - edgeX,
        py,
        edgeX,
        panelH,
      );
    }
  }

  fillSurface(canvases, palette.accent, 96, 148, x, y + h - bandH, w, bandH);
  fillSurface(
    canvases,
    shade(palette.accent, 1.3),
    78,
    186,
    x,
    y + h - bandH,
    w,
    Math.max(1, Math.round(bandH * 0.3)),
  );
}

/**
 * 银灰色竖向波纹金属板立面。
 *
 * 每个单元格 = 一个开间 × 一层：
 *  - 底色为竖向波纹板，逐条绘制暗-亮-暗的横向渐变模拟折板起伏；
 *  - 波峰低粗糙度、波谷高粗糙度，配合高度差生成真实波纹法线；
 *  - 底部一道深色金属层间缝，与模型楼层线脚对齐。
 */
function drawCorrugatedMetalFacadeCell(
  canvases: Canvas3D,
  palette: FacadePalette,
  originX: number,
  originY: number,
  size: number,
  _windowRatio: number,
): void {
  const x = originX;
  const y = originY;
  const w = size;
  const h = size;

  const bandH = Math.max(4, Math.round(h * 0.04));
  const ribAreaH = h - bandH;

  fillSurface(canvases, shade(palette.wall, 0.94), 132, 150, x, y, w, ribAreaH);

  const ribs = 16;
  const ribW = w / ribs;
  for (let index = 0; index < ribs; index += 1) {
    const rx = x + index * ribW;
    const gradient = canvases.color.createLinearGradient(rx, 0, rx + ribW, 0);
    gradient.addColorStop(0, shade(palette.wall, 0.6));
    gradient.addColorStop(0.24, shade(palette.wall, 0.88));
    gradient.addColorStop(0.5, shade(palette.wall, 1.2));
    gradient.addColorStop(0.76, shade(palette.wall, 0.9));
    gradient.addColorStop(1, shade(palette.wall, 0.56));
    fillSurface(canvases, gradient, 96, 200, rx, y, ribW, ribAreaH);

    fillSurface(
      canvases,
      shade(palette.wall, 1.38),
      62,
      240,
      rx + ribW * 0.42,
      y,
      Math.max(1, ribW * 0.18),
      ribAreaH,
    );
    fillSurface(
      canvases,
      shade(palette.wall, 0.5),
      156,
      78,
      rx,
      y,
      Math.max(1, ribW * 0.14),
      ribAreaH,
    );
  }

  fillSurface(canvases, palette.accent, 92, 142, x, y + ribAreaH, w, bandH);
  fillSurface(
    canvases,
    shade(palette.accent, 1.24),
    80,
    176,
    x,
    y + ribAreaH,
    w,
    Math.max(1, Math.round(bandH * 0.28)),
  );
}

/** 由高度图生成切线空间法线贴图（绿通道按画布 Y 轴翻转）。 */
function normalTextureFromHeight(heightCanvas: HTMLCanvasElement, strength: number): THREE.CanvasTexture {
  const sourceContext = createContext(heightCanvas);
  const width = heightCanvas.width;
  const height = heightCanvas.height;
  const source = sourceContext.getImageData(0, 0, width, height).data;
  const target = sourceContext.createImageData(width, height);
  const output = target.data;

  const sample = (x: number, y: number): number => {
    const cx = Math.min(width - 1, Math.max(0, x));
    const cy = Math.min(height - 1, Math.max(0, y));
    return source[(cy * width + cx) * 4] / 255;
  };

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dx = (sample(x + 1, y) - sample(x - 1, y)) * strength;
      const dy = (sample(x, y + 1) - sample(x, y - 1)) * strength;
      const nx = -dx;
      const ny = dy;
      const nz = 1;
      const length = Math.sqrt(nx * nx + ny * ny + nz * nz);
      const offset = (y * width + x) * 4;
      output[offset] = clampByte((nx / length) * 0.5 * 255 + 127.5);
      output[offset + 1] = clampByte((ny / length) * 0.5 * 255 + 127.5);
      output[offset + 2] = clampByte((nz / length) * 0.5 * 255 + 127.5);
      output[offset + 3] = 255;
    }
  }

  const canvas = createCanvas(width, height);
  const context = createContext(canvas);
  context.putImageData(target, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

function colorTextureFromCanvas(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

function dataTextureFromCanvas(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

/**
 * 生成建筑立面 PBR 贴图三件套。
 *
 * @param options 立面配色、开间层数与窗墙比
 * @returns 颜色 / 粗糙度 / 法线贴图，以及贴图覆盖的开间与层数
 */
export function facadeTextureSet(options: FacadeTextureOptions = {}): FacadeTextureSet {
  const bays = Math.max(1, Math.round(options.bays ?? FACADE_BAYS_PER_TILE));
  const floors = Math.max(1, Math.round(options.floors ?? 1));
  const windowRatio = Math.min(0.95, Math.max(0.4, options.windowRatio ?? 0.78));
  const pattern: FacadePattern = options.pattern ?? 'glassGrid';

  const palette: FacadePalette = {
    wall: options.wallColor ?? '#d6d8db',
    accent: options.accentColor ?? '#4b5057',
    glass: options.glassColor ?? '#5b6d79',
    mullion: options.frameColor ?? '#5a6168',
  };

  const width = bays * CELL_SIZE;
  const height = floors * CELL_SIZE;

  const colorCanvas = createCanvas(width, height);
  const roughnessCanvas = createCanvas(width, height);
  const heightCanvas = createCanvas(width, height);

  const canvases: Canvas3D = {
    color: createContext(colorCanvas),
    roughness: createContext(roughnessCanvas),
    height: createContext(heightCanvas),
  };

  for (let floor = 0; floor < floors; floor += 1) {
    for (let bay = 0; bay < bays; bay += 1) {
      if (pattern === 'classicalPilaster') {
        drawClassicalFacadeCell(canvases, palette, bay * CELL_SIZE, floor * CELL_SIZE, CELL_SIZE, windowRatio);
      } else if (pattern === 'stoneSlab') {
        drawStoneSlabFacadeCell(canvases, palette, bay * CELL_SIZE, floor * CELL_SIZE, CELL_SIZE, windowRatio);
      } else if (pattern === 'metalPanel') {
        drawMetalPanelFacadeCell(canvases, palette, bay * CELL_SIZE, floor * CELL_SIZE, CELL_SIZE, windowRatio);
      } else if (pattern === 'panelModule') {
        drawModulePanelFacadeCell(canvases, palette, bay * CELL_SIZE, floor * CELL_SIZE, CELL_SIZE, windowRatio);
      } else if (pattern === 'corrugatedMetal') {
        drawCorrugatedMetalFacadeCell(canvases, palette, bay * CELL_SIZE, floor * CELL_SIZE, CELL_SIZE, windowRatio);
      } else {
        drawFacadeCell(canvases, palette, bay * CELL_SIZE, floor * CELL_SIZE, CELL_SIZE, windowRatio, pattern);
      }
    }
  }

  const map = colorTextureFromCanvas(colorCanvas);
  const roughnessMap = dataTextureFromCanvas(roughnessCanvas);
  const normalMap = normalTextureFromHeight(heightCanvas, 3.2);

  return {
    map,
    roughnessMap,
    normalMap,
    bays,
    floors,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
      normalMap.dispose();
    },
  };
}