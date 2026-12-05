import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

// MV3 injects content scripts as classic scripts; never share ESM chunks with the popup.
export default defineConfig({ root: fileURLToPath(new URL('./', import.meta.url)), publicDir: false,
  build: { outDir: 'dist', emptyOutDir: false, lib: {
    entry: fileURLToPath(new URL('./src/content/content.ts', import.meta.url)), name: 'HireProsContent',
    formats: ['iife'], fileName: () => 'content.js'
  } }
});
