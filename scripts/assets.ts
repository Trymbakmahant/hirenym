import { copyFileSync } from 'node:fs';

for (const path of ['apps/registry/landing.html', 'apps/registry/dashboard.html', 'apps/registry/style.css', 'apps/registry/console.css', 'services/example-maker/draft.html']) {
  copyFileSync(path, `dist/${path}`);
}
