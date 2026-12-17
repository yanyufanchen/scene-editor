/**
 * 资源库内置缩略图静态资源加载。
 *
 * 缩略图 PNG 由 `pnpm generate:thumbnails` 在构建期离线生成并写入
 * `src/assets/thumbnails/`，运行时通过 Vite 静态资源引用直接加载，
 * 不再于首屏在线渲染全部内置资源，避免阻塞主线程。
 */

const thumbModules = import.meta.glob('../assets/thumbnails/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

/** 与生成脚本 `generate-thumbnails-main.js` 保持一致的 key 文件名归一化。 */
function normalizeKey(key: string): string {
  return key.replace(/[^a-zA-Z0-9._-]/g, '_');
}

/** 依据资源库卡片 key 获取预生成的缩略图地址；未预生成时返回空串。 */
export function builtinThumbnailUrl(key: string): string {
  return thumbModules[`../assets/thumbnails/${normalizeKey(key)}.png`] ?? '';
}