import * as THREE from 'three';
import { WebGPURenderer } from 'three/webgpu';
import {
  LABEL_POINTER_HALF_WIDTH,
  LABEL_POINTER_HEIGHT,
  resolveLabelIcon,
  type Label,
} from '@scene/sdk/view';

const LABEL_FONT =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';

const IS_IMAGE_ICON = /^(https?:|data:|asset:|file:|[/.])/i;

/** 标签画布四周留白，缩略图据此把锚点对齐到箭头尖。 */
const LABEL_PAD = 8;

/** 标签缩略图缓存，避免组件反复挂载时重复生成。 */
const labelThumbCache = new Map<string, string>();

interface TextMetricsInfo {
  width: number;
  height: number;
}

function measureText(
  ctx: CanvasRenderingContext2D,
  fontStyle: string,
  text: string,
): TextMetricsInfo {
  ctx.font = fontStyle;
  const metrics = ctx.measureText(text);
  const ascent = metrics.actualBoundingBoxAscent;
  const descent = metrics.actualBoundingBoxDescent;
  const height =
    Number.isFinite(ascent) && Number.isFinite(descent) && ascent + descent > 0
      ? ascent + descent
      : fallbackLineHeight(fontStyle);
  return { width: metrics.width, height };
}

function fallbackLineHeight(fontStyle: string): number {
  const match = /(\d+(?:\.\d+)?)px/.exec(fontStyle);
  const size = match ? Number.parseFloat(match[1]) : 16;
  return size * 1.25;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

/** 将 #rgb / #rrggbb 转成带透明度的 rgba()，与 Label 的底板渐变保持一致。 */
function colorAlpha(color: string, alpha: number): string {
  const hex = color.replace('#', '');
  const full = hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex;
  if (full.length !== 6) return color;
  const r = Number.parseInt(full.slice(0, 2), 16);
  const g = Number.parseInt(full.slice(2, 4), 16);
  const b = Number.parseInt(full.slice(4, 6), 16);
  if (![r, g, b].every((value) => Number.isFinite(value))) return color;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * 归一化内联 SVG，使其能被 `<img>` 正确栅格化。
 *
 * 通过 innerHTML 插入 DOM 时 SVG 会自动进入 SVG 命名空间，但作为
 * `data:image/svg+xml` 解析时必须显式声明 xmlns，否则得到空白图片；
 * 同时缺少 width/height 时浏览器按默认视口比例栅格化，会把图标拉伸，
 * 因此按 viewBox 补出等比宽高。
 */
function normalizeInlineSvg(svg: string): string {
  let out = svg;
  if (!/xmlns\s*=/i.test(out)) {
    out = out.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  const hasSize = /<svg[^>]*\s(width|height)\s*=/i.test(out);
  const viewBox = /viewBox\s*=\s*["']([^"']+)["']/i.exec(out);
  if (!hasSize && viewBox) {
    const parts = viewBox[1].trim().split(/[\s,]+/).map(Number);
    const width = parts[2];
    const height = parts[3];
    if (Number.isFinite(width) && Number.isFinite(height)) {
      out = out.replace(/<svg/i, `<svg width="${width}" height="${height}"`);
    }
  }
  return out;
}

/** 加载图标图片（图片地址、data URL 或内联 SVG 转 data URL）。 */
function loadIconImage(icon: string, isSvg: boolean): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = isSvg
      ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(normalizeInlineSvg(icon))}`
      : icon;
  });
}

interface LabelLayout {
  glyph?: string;
  glyphFont?: string;
  iconImage?: HTMLImageElement | null;
  iconSize?: number;
  plate?: { size: number; radius: number };
  textFont?: string;
}

/**
 * 将标签的真实外观直接绘制到 2D Canvas。
 *
 * 不使用 SVG foreignObject 栅格化，因为不同浏览器对 `<img>` 内嵌
 * foreignObject 的支持不一致，容易导致标签缩略图空白，回退为占位字形。
 * 这里的绘制样式与 Label.buildElement() 保持一致，支持图标、文字两种风格。
 */
async function drawLabelToCanvas(label: Label): Promise<HTMLCanvasElement> {
  const pad = LABEL_PAD;
  const color = label.color;
  const text = label.text;

  const measureCanvas = document.createElement('canvas');
  const measureCtx = measureCanvas.getContext('2d');

  let contentWidth = 0;
  let contentHeight = 0;
  const layout: LabelLayout = {};

  if (!measureCtx) {
    const empty = document.createElement('canvas');
    empty.width = 1;
    empty.height = 1;
    return empty;
  }

  if (label.kind === 'icon') {
    const plateSize = label.plateSize;
    const iconSize = label.iconSize;
    contentWidth = plateSize;
    contentHeight = plateSize + LABEL_POINTER_HEIGHT;
    layout.plate = { size: plateSize, radius: label.plateRadius };
    layout.iconSize = iconSize;

    const resolved = resolveLabelIcon(label.icon);
    if (resolved) {
      const isSvg = resolved.startsWith('<svg');
      if (isSvg || IS_IMAGE_ICON.test(resolved)) {
        layout.iconImage = await loadIconImage(resolved, isSvg);
      } else {
        layout.glyph = resolved;
        layout.glyphFont = `${iconSize}px ${LABEL_FONT}`;
      }
    }
  } else {
    const textFont = `700 16px ${LABEL_FONT}`;
    const metrics = measureText(measureCtx, textFont, text);
    const paddingX = 12;
    const paddingY = 4;
    const border = 1;
    const arrow = 9;
    const arrowOverlap = 1;
    const plateWidth = metrics.width + paddingX * 2 + border * 2;
    const plateHeight = metrics.height + paddingY * 2 + border * 2;
    contentWidth = plateWidth;
    contentHeight = plateHeight + (arrow - arrowOverlap);
    layout.textFont = textFont;
  }

  const width = Math.max(1, Math.ceil(contentWidth) + pad * 2);
  const height = Math.max(1, Math.ceil(contentHeight) + pad * 2);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.textBaseline = 'top';

  const drawText = (
    fontStyle: string,
    value: string,
    x: number,
    y: number,
    fill: string,
    align: CanvasTextAlign = 'left',
  ): void => {
    ctx.font = fontStyle;
    ctx.fillStyle = fill;
    ctx.textAlign = align;
    ctx.fillText(value, x, y);
  };

  if (label.kind === 'icon') {
    const plate = layout.plate!;
    const centerX = contentWidth / 2;
    const plateSize = plate.size;
    const radius = plate.radius;

    // 发光底板：径向渐变（主色 → 深色），外发光模拟图标的辉光
    ctx.save();
    ctx.shadowColor = colorAlpha(color, 0.45);
    ctx.shadowBlur = 12;
    const gradient = ctx.createRadialGradient(
      centerX,
      plateSize * 0.34,
      0,
      centerX,
      plateSize * 0.5,
      plateSize * 0.72,
    );
    gradient.addColorStop(0, colorAlpha(color, 0.4));
    gradient.addColorStop(1, 'rgba(10, 14, 20, 0.88)');
    ctx.fillStyle = gradient;
    roundRectPath(ctx, 0, 0, plateSize, plateSize, radius);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    roundRectPath(ctx, 0.5, 0.5, plateSize - 1, plateSize - 1, radius);
    ctx.stroke();

    // 底部尖角，顶点落在标签画布最下方（即锚点）
    const baseY = plateSize - 1;
    const tipY = baseY + LABEL_POINTER_HEIGHT;
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = 5;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(centerX - LABEL_POINTER_HALF_WIDTH, baseY);
    ctx.lineTo(centerX + LABEL_POINTER_HALF_WIDTH, baseY);
    ctx.lineTo(centerX, tipY);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    const iconSize = layout.iconSize ?? 28;
    const iconX = centerX - iconSize / 2;
    const iconY = (plateSize - iconSize) / 2;
    if (layout.iconImage) {
      ctx.drawImage(layout.iconImage, iconX, iconY, iconSize, iconSize);
    } else if (layout.glyph) {
      ctx.save();
      ctx.textBaseline = 'middle';
      drawText(layout.glyphFont!, layout.glyph, centerX, plateSize / 2, '#ffffff', 'center');
      ctx.restore();
    }
  } else {
    const border = 1;
    const paddingX = 12;
    const paddingY = 4;
    const radius = 6;
    const arrow = 9;
    const arrowOverlap = 1;
    const plateHeight = contentHeight - (arrow - arrowOverlap);

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.4)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = 'rgba(16, 18, 24, 0.82)';
    roundRectPath(ctx, border, border, contentWidth - border * 2, plateHeight - border * 2, radius);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = color;
    ctx.lineWidth = border;
    roundRectPath(ctx, border / 2, border / 2, contentWidth - border, plateHeight - border, radius);
    ctx.stroke();

    drawText(layout.textFont!, text, border + paddingX, border + paddingY, '#ffffff');

    const centerX = contentWidth / 2;
    const baseY = plateHeight - arrowOverlap;
    const tipY = baseY + arrow;
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = 5;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(centerX - arrow, baseY);
    ctx.lineTo(centerX + arrow, baseY);
    ctx.lineTo(centerX, tipY);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  return canvas;
}

/**
 * 渲染标签的三维缩略图：网格地面 + 原点锚点 + 标签面板。
 * 标签面板在画布内居中绘制，相机俯仰随之调整，使原点锚点的投影落在
 * 标签底部的箭头尖上，保证标签完整居中展示，返回 PNG dataURL。
 */
async function renderLabelThumbnailImpl(label: Label, size = 128): Promise<string> {
  const labelCanvas = await drawLabelToCanvas(label);

  // 先确定标签的绘制尺寸：等比缩放到画布内并居中，底部箭头尖即锚点位置。
  const maxWidth = size * 0.82;
  const scale = Math.min(2, maxWidth / labelCanvas.width);
  const drawWidth = labelCanvas.width * scale;
  const drawHeight = labelCanvas.height * scale;
  const drawX = (size - drawWidth) / 2;
  const drawY = (size - drawHeight) / 2;
  // 原点始终投影在画布水平中线上；纵向让锚点落在标签箭头尖（画布留白内侧）
  const anchorY = drawY + drawHeight - LABEL_PAD * scale;

  const container = document.createElement('div');
  container.style.cssText = `position:fixed;left:-10000px;top:0;width:${size}px;height:${size}px;`;
  document.body.appendChild(container);

  const renderer = new WebGPURenderer({
    antialias: true,
    alpha: true,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(size, size, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);
  await renderer.init();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#1a1a20');

  const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 1000);
  camera.position.set(5, 4, 6);

  const grid = new THREE.GridHelper(24, 24, 0x3a3f4a, 0x23262d);
  scene.add(grid);

  const hemi = new THREE.HemisphereLight(0xffffff, 0x1c1c24, 0.9);
  scene.add(hemi);

  // 锚点位于原点，标签底部中心对齐此处。
  const anchor = new THREE.Mesh(
    new THREE.SphereGeometry(0.12, 16, 16),
    new THREE.MeshBasicMaterial({ color: label.color }),
  );
  anchor.position.set(0, 0, 0);
  scene.add(anchor);

  // 让原点投影到标签底部：注视点升高时原点在屏幕上随之下移，
  // 按投影误差迭代修正相机俯仰，几次即收敛。
  const focus = new THREE.Vector3(0, 0.6, 0);
  const projectOriginY = (): number => {
    camera.updateMatrixWorld();
    const projected = new THREE.Vector3(0, 0, 0).project(camera);
    return (-projected.y * 0.5 + 0.5) * size;
  };
  for (let i = 0; i < 24; i += 1) {
    camera.lookAt(focus);
    const error = projectOriginY() - anchorY;
    if (Math.abs(error) < 0.5) break;
    focus.y -= error * 0.05;
  }
  camera.lookAt(focus);
  camera.updateMatrixWorld();

  const renderTarget = new THREE.RenderTarget(size, size, {
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    colorSpace: THREE.SRGBColorSpace,
    depthBuffer: true,
  });
  renderer.setRenderTarget(renderTarget);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  const pixels = await renderer.readRenderTargetPixelsAsync(renderTarget, 0, 0, size, size);
  renderTarget.dispose();

  if (pixels.length !== size * size * 4) {
    await renderer.dispose();
    container.remove();
    return '';
  }

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    await renderer.dispose();
    container.remove();
    return '';
  }

  const data = new Uint8ClampedArray(pixels as Uint8Array);
  // WebGPU 回读为自顶向下行序，WebGL2 回退后端（glReadPixels）为自底向上，
  // 需垂直翻转以统一两个后端的截图方向。
  const isWebGLBackend = Boolean(
    (renderer.backend as unknown as { isWebGLBackend?: boolean }).isWebGLBackend,
  );
  if (isWebGLBackend) {
    const bytesPerRow = size * 4;
    const temp = new Uint8ClampedArray(bytesPerRow);
    for (let top = 0, bottom = size - 1; top < bottom; top += 1, bottom -= 1) {
      temp.set(data.subarray(top * bytesPerRow, (top + 1) * bytesPerRow));
      data.copyWithin(top * bytesPerRow, bottom * bytesPerRow, (bottom + 1) * bytesPerRow);
      data.set(temp, bottom * bytesPerRow);
    }
  }
  ctx.putImageData(new ImageData(data, size, size), 0, 0);
  ctx.drawImage(labelCanvas, drawX, drawY, drawWidth, drawHeight);

  const dataUrl = canvas.toDataURL('image/png');

  await renderer.dispose();
  container.remove();
  return dataUrl;
}

/**
 * 渲染标签三维缩略图（带缓存）。同一标签只生成一次，避免组件反复
 * 挂载（如场景管理 / 资源管理切换）时重复栅格化与 WebGL 渲染。
 */
export function renderLabelThumbnail(label: Label, size = 128): Promise<string> {
  const cached = labelThumbCache.get(label.id);
  if (cached) return Promise.resolve(cached);
  return renderLabelThumbnailImpl(label, size).then((dataUrl) => {
    labelThumbCache.set(label.id, dataUrl);
    return dataUrl;
  });
}