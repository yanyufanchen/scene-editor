import { defineConfig } from 'vite';
import { resolve } from 'node:path';

const root = __dirname;

/** 独立打包缩略图生成页面，供 Electron 离线运行（不打进主应用）。 */
export default defineConfig({
  base: './',
  resolve: {
    alias: {
      '@': resolve(root, 'src'),
      '@scene/shared': resolve(root, '../shared/src/index.ts'),
      '@scene/sdk/view': resolve(root, '../scene-sdk/src/view/index.ts'),
      '@scene/sdk/editor': resolve(root, '../scene-sdk/src/editor/index.ts'),
    },
  },
  build: {
    outDir: 'dist-thumbnails',
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: {
      input: resolve(root, 'thumbnails.html'),
    },
  },
});