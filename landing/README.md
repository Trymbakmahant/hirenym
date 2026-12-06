# HirePros web (Next.js)

`app/page.tsx`, `app/dashboard/`, and `app/privacy/` own the three public routes.
From the repository root run `npm ci`, `npm run build`, then `npm run registry`.
Open `http://127.0.0.1:4173/dashboard` to use the console with the local API.

On Vercel select `landing/` as the root and include files outside that directory
(the shared contracts and npm workspace live at the repository root). Set
`HIREPROS_REGISTRY_ORIGIN=https://hirenym.onrender.com` there. Next exports
the pages to `out/`; the Vercel landing links to the same Next console on Render.
