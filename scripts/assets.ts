import { copyFileSync } from 'node:fs';

for (const path of ['services/example-maker/draft.html']) {
  copyFileSync(path, `dist/${path}`);
}

