import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

const origin = process.env.HIREPROS_REGISTRY_ORIGIN;
if (!origin?.startsWith('https://') || new URL(origin).origin !== origin) {
  throw Error('Set HIREPROS_REGISTRY_ORIGIN to the Render HTTPS origin (no trailing slash).');
}
mkdirSync('dist', { recursive: true });
for (const page of readdirSync('.').filter(name => name.endsWith('.html'))) {
  writeFileSync(`dist/${page}`, readFileSync(page, 'utf8').replaceAll('https://YOUR-REGISTRY.onrender.com', origin));
}
