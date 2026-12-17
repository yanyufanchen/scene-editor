/**
 * 标签（标绘）基础类。
 *
 * 基于 CSS2DRenderer / CSS3DRenderer 封装，将标签渲染为 DOM 覆盖层，
 * 随三维场景中的锚点进行投影。内置 2 种风格：图标风格（发光底板 +
 * 居中图标 + 底部尖角）、文字风格（标题牌 + 底部箭头）。
 * 两种风格都只定义一套外观，具体样式由资源 config 的 params 扩展
 * （图标、主色、底板尺寸、形状等），无需新增组件类型。
 * 标签底部中心对齐锚点（默认高度 0）。
 */
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { CSS3DObject } from 'three/examples/jsm/renderers/CSS3DRenderer.js';
import type { LabelKind, Vec3 } from '@scene/shared';

export type { LabelKind } from '@scene/shared';

const ICON_URL_PATTERN = /^(https?:|data:|asset:|file:|[/.])/i;

/**
 * 内置图标预设：资源配置里的 `icon` 可直接填写预设名（如 `gear`），
 * 渲染为统一风格的内联 SVG，避免把大段 SVG 写进 JSON 配置。
 *
 * 预设统一使用白色描边：既能在深色发光底板上清晰呈现，也能被
 * Canvas 缩略图通过 data URL 栅格化（`currentColor` 在图片中不可用）。
 */
export const LABEL_ICON_PRESETS: Record<string, string> = {
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.6v2.6M12 18.8v2.6M2.6 12h2.6M18.8 12h2.6M5.4 5.4l1.9 1.9M16.7 16.7l1.9 1.9M18.6 5.4l-1.9 1.9M7.3 16.7l-1.9 1.9"/></svg>',
  house: '<svg viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3.6 10.8 12 4l8.4 6.8V20a1 1 0 0 1-1 1h-4.6v-6h-5.6v6H4.6a1 1 0 0 1-1-1z"/></svg>',
  houses:
    '<svg viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2.2 11.6 7.6 7l5.4 4.6V19H2.2z"/><path d="M11 11.6 16.4 7l5.4 4.6V19h-6.6"/></svg>',
  staff:
    '<svg viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="7.4" r="3.3"/><path d="M5.4 20.2c0-3.7 3-6.2 6.6-6.2s6.6 2.5 6.6 6.2"/></svg>',
  flow: '<svg viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4.2 8.4h15.6M4.2 8.4l3.2-3M4.2 8.4l3.2 3"/><path d="M19.8 15.6H4.2M19.8 15.6l-3.2-3M19.8 15.6l-3.2 3"/></svg>',
  maintain:
    '<svg viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14.6 3.4a5.2 5.2 0 0 0-4.7 7.2L3.4 17a2 2 0 0 0 2.8 2.8l6.4-6.5a5.2 5.2 0 0 0 6.6-6.9l-2.8 2.8-2.7-2.7z"/></svg>',
  security:
    '<svg viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.4 19 6v6c0 4.2-2.9 7.4-7 8.6-4.1-1.2-7-4.4-7-8.6V6z"/><path d="m8.8 12.1 2.2 2.2 4.2-4.3"/></svg>',
};

/** 把图标预设名解析为内联 SVG；emoji、图片地址与内联 SVG 原样返回。 */
export function resolveLabelIcon(icon?: string): string | undefined {
  if (!icon) return undefined;
  const trimmed = icon.trim();
  if (!trimmed) return undefined;
  return LABEL_ICON_PRESETS[trimmed] ?? trimmed;
}

/** 将 #rgb / #rrggbb 转成带透明度的 rgba()，用于发光与渐变。 */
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

/** 图标风格底部小尖角尺寸（像素），尖角顶点即锚点。缩略图绘制复用同一数值。 */
export const LABEL_POINTER_HEIGHT = 7;
export const LABEL_POINTER_HALF_WIDTH = 5;

export interface LabelOptions {
  id: string;
  name: string;
  kind: LabelKind;
  category: string;
  /** 标签显示的文本（text 风格使用）。 */
  text?: string;
  /** 主色，用于底板、边框、箭头与发光。 */
  color?: string;
  /** 图标风格使用的图标：预设名（gear / house …）、emoji、图片地址或内联 SVG。 */
  icon?: string;
  /** 锚点世界坐标（标签底部中心对齐该点）。 */
  position?: Vec3;
  /** 风格参数（底板尺寸、图标尺寸、形状等），来自资源 config 的 params。 */
  props?: Record<string, unknown>;
}

const KIND_CLASS: Record<LabelKind, string> = {
  icon: 'scene-label--icon',
  text: 'scene-label--text',
};

export class Label {
  readonly id: string;
  readonly name: string;
  readonly kind: LabelKind;
  readonly category: string;
  readonly text: string;
  readonly color: string;
  readonly icon?: string;
  readonly position: Vec3;
  readonly props: Record<string, unknown>;

  constructor(options: LabelOptions) {
    this.id = options.id;
    this.name = options.name;
    this.kind = options.kind;
    this.category = options.category;
    this.text = options.text ?? options.name;
    this.color = options.color ?? '#4fd1ff';
    this.icon = options.icon;
    this.position = options.position ?? { x: 0, y: 0, z: 0 };
    this.props = options.props ?? {};
  }

  /** 底板边长（像素）。 */
  get plateSize(): number {
    return this.propNumber('plateSize', 44);
  }

  /** 图标边长（像素）。 */
  get iconSize(): number {
    return this.propNumber('iconSize', 28);
  }

  /** 底板形状：chip 为圆角方片，circle 为正圆。 */
  get plateShape(): string {
    return this.propString('shape', 'chip');
  }

  /** 底板圆角半径；正圆形状直接取半边长。 */
  get plateRadius(): number {
    if (this.plateShape === 'circle') return this.plateSize / 2;
    return this.propNumber('radius', 12);
  }

  private propNumber(key: string, fallback: number): number {
    const value = this.props[key];
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  }

  private propString(key: string, fallback: string): string {
    const value = this.props[key];
    return typeof value === 'string' && value.length > 0 ? value : fallback;
  }

  /** 依据标签类型构建对应 DOM 元素（供 CSS2D/CSS3D 使用）。 */
  buildElement(): HTMLElement {
    const root = document.createElement('div');
    root.className = `scene-label ${KIND_CLASS[this.kind]}`;
    root.style.pointerEvents = 'none';
    root.style.userSelect = 'none';
    root.style.whiteSpace = 'nowrap';
    root.style.fontFamily =
      '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';

    if (this.kind === 'icon') this.applyIcon(root);
    else this.applyText(root);
    return root;
  }

  /**
   * 图标风格：发光圆角底板 + 居中图标 + 底部指向锚点的小尖角。
   * 底板与尖角统一由主色驱动，通过 config 换 icon / color / shape
   * 即可扩展出多种样式，而底板风格保持完全一致。
   */
  applyIcon(root: HTMLElement): void {
    const size = this.plateSize;
    const radius = this.plateRadius;

    root.style.position = 'relative';
    root.style.display = 'inline-block';
    root.style.paddingBottom = `${LABEL_POINTER_HEIGHT}px`;
    root.style.textAlign = 'center';

    const plate = document.createElement('div');
    plate.style.width = `${size}px`;
    plate.style.height = `${size}px`;
    plate.style.boxSizing = 'border-box';
    plate.style.borderRadius = `${radius}px`;
    plate.style.background = `radial-gradient(circle at 50% 34%, ${colorAlpha(
      this.color,
      0.4,
    )}, rgba(10, 14, 20, 0.88) 72%)`;
    plate.style.border = `1px solid ${this.color}`;
    plate.style.boxShadow = `0 0 14px ${colorAlpha(this.color, 0.45)}, inset 0 0 12px ${colorAlpha(
      this.color,
      0.3,
    )}, 0 4px 10px rgba(0, 0, 0, 0.45)`;
    plate.style.display = 'flex';
    plate.style.alignItems = 'center';
    plate.style.justifyContent = 'center';

    const iconEl = this.buildIconElement(this.iconSize);
    if (iconEl) plate.appendChild(iconEl);
    root.appendChild(plate);

    const pointer = document.createElement('div');
    pointer.style.position = 'absolute';
    pointer.style.left = '50%';
    pointer.style.bottom = '0';
    pointer.style.transform = 'translateX(-50%)';
    pointer.style.width = '0';
    pointer.style.height = '0';
    pointer.style.borderLeft = `${LABEL_POINTER_HALF_WIDTH}px solid transparent`;
    pointer.style.borderRight = `${LABEL_POINTER_HALF_WIDTH}px solid transparent`;
    pointer.style.borderTop = `${LABEL_POINTER_HEIGHT}px solid ${this.color}`;
    pointer.style.filter = `drop-shadow(0 0 4px ${this.color})`;
    root.appendChild(pointer);
  }

  /** 构建图标元素：内联 SVG、图片或 emoji 字形，尺寸统一由 iconSize 控制。 */
  private buildIconElement(size: number): HTMLElement | null {
    const resolved = resolveLabelIcon(this.icon);
    if (!resolved) return null;

    if (resolved.startsWith('<svg')) {
      const wrapper = document.createElement('span');
      wrapper.innerHTML = resolved;
      const svgEl = wrapper.querySelector('svg');
      if (svgEl) {
        svgEl.style.width = `${size}px`;
        svgEl.style.height = `${size}px`;
        svgEl.style.display = 'block';
      }
      wrapper.style.display = 'flex';
      wrapper.style.lineHeight = '1';
      return wrapper;
    }

    if (ICON_URL_PATTERN.test(resolved)) {
      const image = document.createElement('img');
      image.src = resolved;
      image.alt = this.name;
      image.style.width = `${size}px`;
      image.style.height = `${size}px`;
      image.style.objectFit = 'contain';
      image.style.display = 'block';
      return image;
    }

    const glyph = document.createElement('span');
    glyph.textContent = resolved;
    glyph.style.display = 'block';
    glyph.style.fontSize = `${size}px`;
    glyph.style.lineHeight = `${size}px`;
    glyph.style.color = '#ffffff';
    return glyph;
  }

  /** 文字风格：深色标题牌 + 主色描边 + 底部箭头。 */
  applyText(root: HTMLElement): void {
    const plate = document.createElement('div');
    plate.textContent = this.text;
    plate.style.padding = '4px 12px';
    plate.style.fontSize = '16px';
    plate.style.fontWeight = '700';
    plate.style.color = '#ffffff';
    plate.style.background = 'rgba(16, 18, 24, 0.82)';
    plate.style.border = `1px solid ${this.color}`;
    plate.style.borderRadius = '6px';
    plate.style.boxShadow = `0 0 10px ${this.color}55, 0 2px 8px rgba(0, 0, 0, 0.4)`;

    const arrow = document.createElement('div');
    arrow.style.width = '0';
    arrow.style.height = '0';
    arrow.style.margin = '-1px auto 0';
    arrow.style.borderLeft = '9px solid transparent';
    arrow.style.borderRight = '9px solid transparent';
    arrow.style.borderTop = `9px solid ${this.color}`;
    arrow.style.filter = `drop-shadow(0 0 5px ${this.color})`;

    root.appendChild(plate);
    root.appendChild(arrow);
  }

  /** 生成 CSS2DObject（DOM 覆盖层，随相机投影），底部中心对齐锚点。 */
  createCSS2DObject(position?: Vec3): CSS2DObject {
    const object = new CSS2DObject(this.buildElement());
    // center (0.5, 1) 使元素底部中心对齐锚点，标签整体向上延伸。
    object.center.set(0.5, 1);
    const pos = position ?? this.position;
    object.position.set(pos.x, pos.y, pos.z);
    object.userData.labelId = this.id;
    return object;
  }

  /** 生成 CSS3DObject（DOM 参与三维变换）。 */
  createCSS3DObject(position?: Vec3): CSS3DObject {
    const object = new CSS3DObject(this.buildElement());
    const pos = position ?? this.position;
    object.position.set(pos.x, pos.y, pos.z);
    object.userData.labelId = this.id;
    return object;
  }

  toJSON(): LabelOptions {
    return {
      id: this.id,
      name: this.name,
      kind: this.kind,
      category: this.category,
      text: this.text,
      color: this.color,
      icon: this.icon,
      position: this.position,
      props: this.props,
    };
  }
}