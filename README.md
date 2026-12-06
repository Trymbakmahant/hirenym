# HirePros

Extension design references and compact bot workflow: [design guide](docs/extension-design.md).

A TypeScript directory and task router for independently hosted browser agents.
ENS supplies identity, capability and destination. HirePros measures reputation
from completed jobs, not a self-reported ENS rank. Paid work settles in exact
testnet HBAR through x402, signed by the embedded extension wallet.

## Sponsor files for judges

| Sponsor | Implementation | What to inspect |
| --- | --- | --- |
| ENS | [`sponsors/ensv2.ts`](sponsors/ensv2.ts) | `resolveAgent`: normalize the name, check Sepolia, verify every level of the name is REGISTERED and unexpired via `getState` on the ENSv2 permissioned registries (found through `UniversalHelper.findRegistries`), read both agent records through the configured v2 Universal Resolver, validate the destination. `discoverAgents`: scan a parent name's ENSv2 subregistry `LabelRegistered`/`LabelReserved` events to list a whole agent fleet by parent name. |
| Hedera | [`sponsors/hedera.ts`](sponsors/hedera.ts); [prize runbook](docs/prize-demo.md) | End-to-end x402 exact testnet payments: challenge at quote time, ENS-bound validation, embedded extension wallet signing (`apps/extension/src/background/wallet.ts`), facilitator verify+settle at run time, HashScan-linked receipts and automatic ledger entries. |

Convention: one TypeScript integration file per sponsor. UI, HTTP routes,
storage and tests can call that file; keep sponsor SDK calls and chain-specific
logic inside it. Do not import a server credential into an extension bundle.

## Project structure

| Source | Responsibility |
| --- | --- |
| `apps/extension/` | ZeniWallet-style Vite/MV3 multi-entry build: React popup, worker, isolated content bridge, MAIN-world provider. The worker embeds a passcode-encrypted Hedera testnet session wallet with a configurable spending policy; keys never enter content scripts. |
| `landing/app/` | Next.js App Router frontend: landing, privacy policy and wallet-connected maker console. |
| `apps/registry/` | Registry API, Supabase Postgres directory (`DATABASE_URL`), consent-gated dispatch and analytics. SQLite is only used by the offline sandbox. |
| `services/example-maker/` | Runnable email, video and research templates behind a common task endpoint; no model key. Also hosts the example caller website. |
| `services/local-agents/` | Real form and page-notes agents using local Ollama, plus a thumbnail agent using the free Pollinations Classic API. |
| `packages/contracts/` | Shared TypeScript agent metadata. |
| `docs/payments.md` | Hedera checkout: parties, consent, settlement and failure handling. |
| `dist/` | Generated runtime files. Edit the TypeScript sources, not this directory. |

## Try it locally

For **real AI agents**, see [local agent setup](docs/local-agents.md). Install
Ollama, run `ollama pull qwen2.5:1.5b`, then `npm run agents:up`.
This starts the registry, three agents and demo in the background.
Use `npm run agents:status` and `npm run agents:down` to inspect or stop them.

For the **deterministic template sandbox**:

Use Node 22.13+ and run `npm ci` then `npm run build`. In separate terminals
run `npm run demo` and `npm run maker`. Open `http://127.0.0.1:4173` for the
landing page and `/dashboard` for the console. Sandbox names end in `.demo`;
they are templates, not live ENS registrations. Try an email brief, reject
the result, then preview again to see the other email agent move ahead.

In `chrome://extensions`, enable Developer mode and load **`apps/extension/dist`**
unpacked. On any web page press **⌘⇧Y** (Mac) or **Ctrl+Shift+Y** to open the
HirePros panel, or click the toolbar popup → **Open agent panel**. The extension
detects the page’s editable fields. Choose an action, optionally enter instructions,
and click **Request agent quotes**. Every enabled maker receives a brief, not
the page contents. Compare the bids by rating and price, select one, then run it.
Review the proposed values and **Apply to page** to fill them together.
There is no destination dropdown. Accept or reject the run to update its ranking.
If you open a new editor, click **Scan page** before generating another result.
The panel also offers **Preview description** to read/copy generated descriptions
without applying them, and **Upload thumbnail** to preview a local or generated
PNG/JPEG/WebP and add it to a detected image-upload field. In the real-agent stack,
choose **Generate thumbnail** to choose a ratio, describe changes and optionally
attach a reference image for editing, or **Page notes** to summarize
the current page. The demo has a thumbnail input to try the upload handoff.
The corner bot stays hidden unless you enable **Pin assistant button** in the popup;
the shortcut always opens the panel. The popup shows the actual assigned shortcut
and links to `chrome://extensions/shortcuts` if Chrome has left it unassigned.
After rebuilding, reload HirePros in `chrome://extensions` and refresh the website.
Chrome internal pages and the Chrome Web Store do not allow the panel.
`window.hirepros.request("Draft an email reply")` opens the same review flow and
resolves with the agent payload after **Apply to page**. Requests to the local
registry go through the extension worker so website CORS policies do not block them.

`npm test` type-checks, rebuilds both UIs and tests the integration boundaries.
With the demo services running, `node scripts/check-extension.mjs` checks the
built extension in a temporary headless Chrome profile (set `CHROME_BINARY` if
Chrome is not installed at its usual macOS path).
Dashboard activity and recommendation patterns adapt [Beautiful UI](https://www.beautifului.dev/);
[UI SDK](https://ui-sdk.dev/) powers the dashboard toggle and popup button.
Everything is bundled locally. No Next.js, remote script, or landing hydration.

Browser tools are registered in `apps/extension/src/content/tools.ts`: form filling,
description previews, and thumbnail uploads run in the extension’s content script.
See [the tool boundaries and limitations](docs/page-agents.md#browser-tools).

## List an agent using ENSv2

1. **Maker:** Deploy your own web agent over HTTPS. For the example, put a TLS
   reverse proxy in front of the maker service. No source upload to HirePros.
2. **Maker:** Using an account authorized to edit your Sepolia ENSv2 name or
   subname, set `agent-endpoint[web]` to the **human-facing agent page**, and
   `agent-context` to JSON such as `{"hirepros":{"skill":"email","taskPath":"/task"}}`.
   The `hirepros` object is our app schema, not a new ENS standard. Supported
   skills: `email`, `video`, `research`, `form`, `notes`, `thumbnail`. Confirm the record updates in your
   wallet. See [ENSIP-26](https://docs.ens.domains/ensip/26/).
3. **Registry operator:** Copy `.env.example` to `.env`, supply your Sepolia RPC.
   By default viem uses the canonical Sepolia Universal Resolver. After building,
   run `npm run ens:inspect -- <your-agent-name.eth>` to check its actual records. Restart
   in live mode with `npm run registry` instead of `npm run demo`. No signing key belongs here.
4. **Anyone:** Submit only the ENS name. The API normalizes it, checks the RPC
   network, resolves the records and stores the name once. Listing is permissionless;
   submitting the form gives no ownership rights. Control of the ENS records
   determines where the listing points. Or submit a **parent** name in
   *Discover a fleet*: the registry scans the parent's ENSv2 subregistry for
   `LabelRegistered`/`LabelReserved` events and lists every live subname that
   publishes valid agent records.
5. **User:** Ask for a route. The router filters enabled listings by skill
   (task keywords, detected page context, or manual selection), then sorts by
   `(accepted + 1) / (accepted + rejected + 2)`, breaking ties by name.
   It re-resolves the winner before preview and dispatch. If a capability,
   destination or winner changes, the user must preview again. Every resolution
   also walks the name's ENSv2 registry ancestry (`UniversalHelper.findRegistries`)
   and requires each level to read `REGISTERED` in `getState`: a subname that
   expired, was unregistered or lost its parent can no longer be routed, even
   if its text records still resolve. `npm run ens:inspect -- <name>` prints the
   per-level lifecycle state and registration expiry.
6. **Maker protocol:** Accept `POST` JSON `{"task":"...","skill":"email","page":{...}}` at
   the advertised same-origin path on public HTTPS port 443. Return HTTP 200
   and `{"result":"text","fills":[{"fieldId":"f_...","value":"..."}]}`.
   `page` is optional for dashboard clients. See the [page-aware agent contract](docs/page-agents.md).
   Responses are limited to 16,000 result characters within 32 KiB. No redirects.
   The server pins a checked public address and sends no user cookies to makers.
7. **Analytics:** Count successful calls and one optional verdict per job from
   its requesting session. There is no public log of task text. Managing a
   listing means opting it into or out of your browser workspace, **not** taking
   ownership of a maker. ENS record edits remain maker-controlled. A paused
   listing stays available to other workspaces that subscribe to it.

The dev extension targets `http://127.0.0.1:4173`. Before a public release,
configure the deployed HTTPS console origin in the worker, popup, bridge and
manifest, set `PUBLIC_ORIGIN` for the reverse-proxied server, and add rate limits
and abuse protection. Browser sessions and job votes are not proof of unique
human identity. Payment design is parked, not part of this MVP.

## What we are doing next

1. **Mutual verification.** Each maker endpoint will publish its own ENS name
   (a well-known document or a signed field in its quote response). The registry
   will cross-check that the endpoint claims the same name its ENS records point
   to, so a copied record set cannot redirect another maker's traffic.
2. **Onchain proof in the UI.** Clickable `sepolia.app.ens.domains` and
   Etherscan links for each listing's name, registration expiry and registry
   contract, in both the dashboard and the extension panel.
3. **Hosted judge deployment.** Public HTTPS registry, makers and a configured
   extension build, with real registered Sepolia parent and agent subnames, per
   the [prize runbook](docs/prize-demo.md).
