# HirePros web (Next.js)

`app/page.tsx`, `app/dashboard/`, and `app/privacy/` own the three public routes.
Next.js exports all three routes to `landing/out/`. The registry serves them
alongside `/api` from the same origin on [Render](https://hirenym.onrender.com).
There is no separate frontend deployment.

From the repository root run `npm ci`, `npm run build`, then `npm run demo`
to preview the console at `http://127.0.0.1:4173/dashboard` without production
credentials. For live mode, see the [deployment guide](../docs/deployment.md).
