import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const path = (file: string) => fileURLToPath(new URL(file, import.meta.url));

export default defineConfig({
  root: path('./'),
  build: {
    outDir: path('../../dist/apps/registry'),
    emptyOutDir: false,
    rollupOptions: {
      input: path('index.html'),
    },
  },
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:4173',
    },
  },
});
