# Alpha and Beta: free extension test makers

One standalone Node service, deployed twice. It runs without credentials, an LLM,
or the rest of the monorepo. It does not make external network requests.

1. Push this directory to the branch you will deploy.
2. In Render choose **New > Blueprint**, select that branch, and set **Blueprint
   Path** to `services/hosted-maker/render.yaml`. The root `render.yaml` is for
   the registry, not these agents.
3. If creating Web Services manually instead, create two Node services, both with
   **Root Directory** `services/hosted-maker`, **Build** `npm ci`, **Start**
   `npm start`, **Health Check** `/health`. Use the variant and ENS name from the
   blueprint. Render supplies `PORT` and `RENDER_EXTERNAL_HOSTNAME`. For a custom
   hostname set `HIREPROS_PUBLIC_HOST` to that exact host, not a URL.
4. Copy each service's actual public URL. Visit `/health` and check `name` and
   `skills`. In the maker dashboard register that exact ENS identity with its
   own service URL, task path `/task`, and the skills `research`, `notes`, and
   `thumbnail`. Leave payout and base rate blank. If the ENS label is taken,
   choose an available one and change `MAKER_ENS_NAME` to match before listing.
5. Open both health pages before a demo: a sleeping free instance can miss the
   registry's four-second quote deadline. In the extension, request Page Notes
   on an article. Both makers should bid `Free / request`.

Notes extracts supplied sentences; research reports page excerpts or, when the
extension shares only metadata, the description and headings. It does not search
the web. Thumbnails are locally rendered PNG designs; reference-image edits are
not supported and do not get a bid.

Local check from this directory: `npm ci && npm test`.
