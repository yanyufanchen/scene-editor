import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  build: {
    target: 'es2020',
    outDir: 'dist/umd',
    emptyOutDir: false,
    sourcemap: false,
    minify: true,
    lib: {
      entry: resolve(__dirname, 'src/view/index.ts'),
      name: 'SceneSDK',
      formats: ['umd'],
      fileName: () => 'view.umd.js',
    },
  },
});