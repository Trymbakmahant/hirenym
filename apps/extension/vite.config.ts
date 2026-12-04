import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const path = (file: string) => fileURLToPath(new URL(file, import.meta.url));
export default defineConfig({ root: path('./'), build: { outDir: 'dist', rollupOptions: {
  input: { popup:path('index.html'), background:path('src/background/service-worker.ts'),
    content:path('src/content/content.ts'), inpage:path('src/inpage/inpage.ts') },
  output: { entryFileNames: c => c.name === 'popup' ? 'assets/[name]-[hash].js' : '[name].js' }
} } });
