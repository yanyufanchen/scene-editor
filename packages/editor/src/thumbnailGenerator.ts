/**
 * 构建期缩略图生成入口。
 *
 * 该模块不打进主应用，仅由 `vite.thumbnails.config.ts` 打包成独立页面，
 * 在 Electron 隐藏窗口中离线运行，把资源库内置资源的缩略图渲染成 PNG
 * 写入 `src/assets/thumbnails/`，运行时直接引用静态资源，避免首屏卡顿。
 */
import {
  renderBuiltinModelThumbnails,
  type ThumbnailSpec,
} from '@/services/modelViewer';
import { renderLabelThumbnail } from '@/services/labelViewer';
import {
  BUILTIN_LABELS,
  BUILTIN_MODEL_RESOURCES,
  BUILTIN_MODELS,
  BUILTIN_PLOT_RESOURCES,
  resourceModelType,
} from '@/services/library';

export interface GeneratedThumbnails {
  /** key -> dataURL 映射（基础几何体、模型资源与标绘资源）。 */
  models: Record<string, string>;
  /** key -> dataURL 映射（标签）。 */
  labels: Record<string, string>;
}

function collectBuiltinSpecs(): ThumbnailSpec[] {
  const specs: ThumbnailSpec[] = BUILTIN_MODELS.map((item) => item.type);
  BUILTIN_MODEL_RESOURCES.forEach((item) => {
    const modelType = resourceModelType(item);
    if (modelType) specs.push({ key: item.id, type: modelType, resourceId: item.id });
  });
  BUILTIN_PLOT_RESOURCES.forEach((item) => {
    const modelType = resourceModelType(item);
    if (modelType) specs.push({ key: item.id, type: modelType, resourceId: item.id });
  });
  return specs;
}

export async function generateAllThumbnails(): Promise<GeneratedThumbnails> {
  const models = await renderBuiltinModelThumbnails(collectBuiltinSpecs());
  const entries = await Promise.all(
    BUILTIN_LABELS.map(async (label) => {
      try {
        return [label.id, await renderLabelThumbnail(label)] as const;
      } catch (error) {
        console.error(`生成标签缩略图失败: ${label.id}`, error);
        return [label.id, ''] as const;
      }
    }),
  );
  const labels = Object.fromEntries(entries.filter(([, url]) => url));
  return { models, labels };
}

declare global {
  interface Window {
    __generateThumbnails?: () => Promise<GeneratedThumbnails>;
  }
}

// 生成页面由 Electron 通过 executeJavaScript 调用该全局函数。
if (typeof window !== 'undefined') {
  window.__generateThumbnails = generateAllThumbnails;
}