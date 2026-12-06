# Deployment guide

Architecture: **2 backends + 1 static landing**. Nothing else is ours to host —
the x402 facilitator is run by x402.org, ENS resolution uses public/paid RPCs, HCS is the Hedera network.

| Piece | Where | Why |
|---|---|---|
| Registry API + maker console | Render (1 web service) | Dashboard uses same-origin session cookies — must not split from the API |
| Landing page | Vercel (static) | Marketing surface, links to the console |
| Maker agents | your machine + cloudflared tunnel | needs Ollama (~2-4GB RAM) — impossible on Render free tier; move to a VPS later |
| Extension | Chrome Web Store zip / developer mode | talks to whatever registry URL is set in the popup |

## 1. Registry on Render

`render.yaml` is a Render blueprint: New → Blueprint → connect the repo.
Set these server environment variables:

- `SEPOLIA_RPC_URL` — Alchemy/Infura Sepolia endpoint (public RPC works but is rate-limited for fleet scans)
- `PUBLIC_ORIGIN` — `https://<your-service>.onrender.com` (required: the server validates the Host header against it)
- `DATABASE_URL` — Supabase dashboard → **Connect → Session pooler → URI** (IPv4, port 5432). Replace the password placeholder with the URL-encoded database password. On Render this goes on **hirenym**, not the makers, extension or Vercel. Do not use the Supabase HTTPS project URL, anon key, or service-role API key.
- `NODE_EXTRA_CA_CERTS` — `/opt/render/project/src/supabase/prod-ca-2021.crt`; the public Supabase Root 2021 CA is checked into this repo.

Use Node 22.13+ and start in live mode (no `--demo`). Verify `/api/dashboard` reports
`"demo":false` and `/api/parent-config` reports `hirepro.eth`. Hosted configuration
is read-only and pins the existing Sepolia subregistry; don't provision the parent again.
The live registry creates and reuses its own `hirepros` schema on startup. Use a
database role allowed to create/own this schema; don't expose it via Supabase's
Data API. Remote connections verify TLS; the checked-in Supabase CA is loaded
through `NODE_EXTRA_CA_CERTS`, never disable TLS checks. No SQL Editor
setup or browser keys are necessary. Missing/unreachable Postgres fails startup.
Only `--demo` on loopback opens SQLite. Render cold starts can still delay requests
but no longer discard listings, subscriptions, runs, ledger or review receipts.
If HCS auditing is enabled, pin `HEDERA_HCS_TOPIC` so the topic ID isn't tied to a local cache.

**Existing deployment:** before changing env or triggering a redeploy, take a
consistent SQLite backup from the old running instance (`sqlite3 .data/sepolia.sqlite
".backup '/path/to/backup.sqlite'"`) and copy the backup off Render. Pause writes
during cutover. With the new code built and `DATABASE_URL` set privately, run
`npm run db:import -- /absolute/path/to/backup.sqlite` once against an empty target.
It runs in one transaction, preserves IDs and refuses demo data or a nonempty
target; it never deletes the original. Then deploy the registry. If the old
instance data is already gone, re-list existing ENS names without minting.
Lost historical offchain runs/votes cannot be reconstructed by setting an env var.

### Activate self-serve agent registration (Sepolia only)

1. Serve the updated dashboard. Go to **Agent status → Advanced → Parent Name Setup**
   and connect the wallet with registrar-admin rights on `hirepro.eth` (on Sepolia).
2. Choose **Activate public registration**. Review the deployment transaction, then the
   separate `grantRootRoles(1, claimer)` transaction. The only recipient of this role is
   the fixed registrar at `0x5d2807BefcC495a5803EA3f903164f9E3363615A`.
   The client checks its runtime bytecode before the grant. If interrupted, reopen the
   same control: confirmed steps are detected onchain. No environment variable or hot key.
3. With an unrelated Sepolia wallet, open **Overview → Add new agent**. One transaction
   creates its dedicated resolver, writes both records, and registers the subname to the
   maker. Listing and checking the endpoint are separate offchain steps. If listing fails
   after a confirmed claim, use **List it instead**; don't claim the name again.

The contract accepts available 3–63 character lowercase ASCII labels, excluding reserved
words, with one-year registrations and at most three successful claims per address over
its lifetime. This is not Sybil resistance; someone can use more wallets, and public
first-come claims can be front-run. The parent retains registry-level authority. To stop
future public claims, the operator can call `revokeRootRoles(1, claimer)` on the fleet registry.
Existing names and independently listed ENS agents do not require an active public claimer.

Source: `packages/registrar/src/HireProSubnameClaimer.sol`. From repo root regenerate the
browser artifact with `node scripts/compile-claimer.mjs` (native solc 0.8.33). Test locally
against the actual Sepolia contracts with
`forge test --root packages/registrar --use "$(command -v solc)" --fork-url "$SEPOLIA_RPC_URL"`.
Fork tests simulate the operator grant; they never broadcast.

### ENS identity and HCS reputation

ENSv2 on Sepolia is the routing authority, not a ratings database: the registry
resolves the live name and the owner's endpoint, skills and Hedera payout record
before accepting a maker's quote. Show judges the ENS record, then the matching
maker and payout in a bid. A conflicting paid quote is refused.

Set `HEDERA_AUDIT_ACCOUNT` (funded testnet account), `HEDERA_AUDIT_KEY`
(matching DER private key, server secret only) and `HEDERA_HCS_TOPIC` (a
persistent topic ID). Use a submit-key-protected topic with the payer's key.
`/api/ratings-config` reports configuration, not proof of funds or permission.
No Sepolia review contract, ETH or attestor key is required. Keep the ENS RPC.

Complete a new job and choose **Accept / Reject · publish on HCS**. Verify the
HashScan transaction, topic and sequence. Each `hirepros.review.v1` message
contains the ENS name, namehash, ENS chain ID, hashed job ID and verdict. No
task text, page contents or receipt token is published. Postgres indexes
confirmed receipts for rankings; historical local votes are not HCS reviews.
HCS proves publication and ordering, not a buyer signature or work quality.
The registry authorizes the requester and sponsors up to 100 new reviews per
24 hours with a 1 HBAR transaction fee ceiling. Retries reconcile the original
transaction without publishing a second message. If delivery remains uncertain,
investigate that ID; no rating is counted until consensus is verified.

## 2. Landing on Vercel

Import `landing/` as the Vercel project root. Set `HIREPROS_REGISTRY_ORIGIN` to the
actual Render HTTPS origin (no trailing slash). Use the Next.js framework preset
and include files outside the root directory for workspace dependencies. The Next
build exports the site to `landing/out/`. Render serves the same frontend at
`/dashboard` on the API origin so cookies and wallet registration work as before.

## 3. Makers via tunnel

```sh
cloudflared tunnel --url http://127.0.0.1:4175       # terminal 1: leave running
# Terminal 2: Ollama must be running locally with qwen2.5:1.5b installed.
HIREPROS_PUBLIC_HOST=YOUR-TUNNEL.trycloudflare.com HIREPROS_ENS_PARENT=hirepro.eth npm run agents
```
Leave all `HEDERA_NOTES_*` unset for the first free test. If port 4175 is occupied by the
demo stack, stop it first. Mint (or register an already minted) `notes-alpha.hirepro.eth`
with skill `notes`, your public tunnel endpoint and task path `/agents/notes-alpha`.
A quick tunnel URL can change; use a stable hostname or update the ENS record if it does.

## 4. Extension

`HIREPROS_REGISTRY_ORIGIN=https://YOUR-SERVICE.onrender.com ./scripts/pack-extension.sh`
produces `hirepros-extension.zip` pointed at Render on fresh installs.
Chrome Web Store review typically takes days — for the hackathon, judges can also install the same
zip via `chrome://extensions` → developer mode → load unpacked (unzip first).
For an existing install, set the Render origin in the popup's Advanced settings.
From a second computer, open a regular HTTPS article, request Page Notes, choose the
registered maker, run, and rate. A successful free run should not prompt for a wallet.
