import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The inbox. The widget is built separately so it stays one small dependency-free file.
export default defineConfig({
  root: 'src/dashboard',
  publicDir: '../../public',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src/dashboard', import.meta.url)) } },
  build: {
    outDir: '../../dist',
    emptyOutDir: true,
    rolldownOptions: {
      input: {
        inbox: fileURLToPath(new URL('./src/dashboard/index.html', import.meta.url)),
        // Public documentation, served at /docs without signing in.
        docs: fileURLToPath(new URL('./src/dashboard/docs.html', import.meta.url)),
      },
    },
  },
});
