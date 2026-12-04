import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({ build: {
  outDir: 'dist/apps/registry', emptyOutDir: false,
  lib: { entry: fileURLToPath(new URL('./dashboard.ts', import.meta.url)), formats: ['es'], fileName: () => 'dashboard.js' }
} });
