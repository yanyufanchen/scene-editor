import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true,
    minify: false,
    lib: {
      entry: {
        view: resolve(__dirname, 'src/view/index.ts'),
        editor: resolve(__dirname, 'src/editor/index.ts'),
      },
      formats: ['es'],
      fileName: (_format, entryName) => `${entryName}.esm.js`,
    },
    rollupOptions: {
      external: (id) => id === 'three' || id.startsWith('three/'),
    },
  },
});