# Alpha and Beta: paid x402 extension test makers

One standalone Node service, deployed twice. It runs without an LLM or the rest of
the monorepo. Its only external calls are to the public x402 facilitator.

## Payment mode (production)

When `HEDERA_PAY_TO` is a Hedera testnet account (`0.0.xxxxx`), every quote and
execution is an exact-price x402 challenge for `HEDERA_PRICE_TINYBARS` tinybars
(default `50000000` = 0.5 HBAR, roughly $0.05). There are no free tasks in this
mode: an unpaid request receives HTTP 402 with the payment challenge, a paid
request is verified with the facilitator before any work runs, and the payment is
settled on Hedera testnet only when the result is delivered. The payment receipt
is returned in the `Payment-Response` header. Retries of the same signed payment
resume the original job instead of charging twice.

Set on each Render service:

| Variable | Value |
|---|---|
| `HEDERA_PAY_TO` | The Hedera testnet account that receives revenue, e.g. `0.0.12345` |
| `HEDERA_PRICE_TINYBARS` | Price per task in tinybars, e.g. `50000000` for 0.5 HBAR |

The same account must be published as `hederaTestnetPayTo` in the agent's ENS
`agent-context` record; the registry refuses challenges that pay anyone else.
Without `HEDERA_PAY_TO` the service falls back to free quoting for local
development only — do not run the demo unconfigured.

## Deployment

1. Push this directory to the branch you will deploy.
2. In Render choose **New > Blueprint**, select that branch, and set **Blueprint
   Path** to `services/hosted-maker/render.yaml`. The root `render.yaml` is for
   the registry, not these agents.
3. If creating Web Services manually instead, create two Node services, both with
   **Root Directory** `services/hosted-maker`, **Build** `npm ci`, **Start**
   `npm start`, **Health Check** `/health`. Use the variant and ENS name from the
   blueprint. Render supplies `PORT` and `RENDER_EXTERNAL_HOSTNAME`. For a custom
   hostname set `HIREPROS_PUBLIC_HOST` to that exact host, not a URL.
4. Copy each service's actual public URL. Visit `/health` and check `name`,
   `skills` and `paid: true`. In the maker dashboard register that exact ENS
   identity with its own service URL, task path `/task`, the skills `research`,
   `notes`, `thumbnail` and `form`, and the payout account.
5. Open both health pages before a demo: a sleeping free instance can miss the
   registry's four-second quote deadline. In the extension, request Page Notes
   on an article. Both makers should bid an HBAR price; the buyer approves the
   payment in the extension wallet and the settlement lands on Hedera testnet.

Notes extracts supplied sentences; research reports page excerpts or, when the
extension shares only metadata, the description and headings. It does not search
the web. Thumbnails are locally rendered PNG designs; reference-image edits are
not supported and do not get a bid.

Form filling drafts template titles and descriptions from the task, or copies
explicitly labelled values from the task or an attached document into matching
fields. For example, `Name: Ada; Category: Education` fills fields with those
labels; dropdown labels are mapped to their actual option values. Unknown fields,
conflicting values and facts that exceed a character limit are left unchanged.
Results contain only detected field IDs and plain text values. Users review them
before clicking **Apply to page**; no form is submitted automatically. Form quotes
require `fieldCount` between 1 and 12. Execution requires `page.fields` and accepts
optional `sourceText` up to 12,000 characters.

After deploying, add `form` to each maker's existing ENS `hirepros.skills` (or
legacy `hirenym.skills`) list using **Update records for a name you own** in the
dashboard. Preserve its other capabilities, task path, payout and pricing. The
backend health response alone does not change the ENS capability list.

Local check from this directory: `npm ci && npm test`.
