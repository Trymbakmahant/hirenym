import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const path = (file: string) => fileURLToPath(new URL(file, import.meta.url));
const registry = process.env.HIREPROS_REGISTRY_ORIGIN || 'http://127.0.0.1:4173';
if (registry !== 'http://127.0.0.1:4173' && (new URL(registry).origin !== registry || !registry.startsWith('https://'))) {
  throw Error('HIREPROS_REGISTRY_ORIGIN must be a public HTTPS origin without a trailing slash.');
}
export default defineConfig({ root: path('./'), define: { __REGISTRY_ORIGIN__: JSON.stringify(registry) }, build: { outDir: 'dist', rollupOptions: {
  input: { popup:path('index.html'), background:path('src/background/service-worker.ts'),
    inpage:path('src/inpage/inpage.ts') },
  output: { entryFileNames: c => c.name === 'popup' ? 'assets/[name]-[hash].js' : '[name].js' }
} } });
