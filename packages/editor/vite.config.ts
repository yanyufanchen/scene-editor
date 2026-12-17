import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { resolve } from 'node:path';

const root = __dirname;

export default defineConfig({
  plugins: [vue()],
  base: './',
  resolve: {
    alias: {
      '@': resolve(root, 'src'),
      '@scene/shared': resolve(root, '../shared/src/index.ts'),
      '@scene/sdk/view': resolve(root, '../scene-sdk/src/view/index.ts'),
      '@scene/sdk/editor': resolve(root, '../scene-sdk/src/editor/index.ts'),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
  },
});