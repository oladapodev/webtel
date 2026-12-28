import { defineConfig } from 'vite';

export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    target: 'es2020',
    lib: {
      entry: 'src/widget/index.ts',
      name: 'Webtel',
      formats: ['iife'],
      fileName: () => 'widget.js',
    },
  },
});
