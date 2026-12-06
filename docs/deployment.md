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
Set two environment variables after creation:

- `SEPOLIA_RPC_URL` — Alchemy/Infura Sepolia endpoint (public RPC works but is rate-limited for fleet scans)
- `PUBLIC_ORIGIN` — `https://<your-service>.onrender.com` (required: the server validates the Host header against it)

Free-tier caveats: cold starts after inactivity; SQLite is ephemeral so listings reset on redeploy.
That is safe by design — ENS is the only source of truth, listings re-resolve, and the parent
config is re-saved with one click in Parent Name Setup (it detects the existing onchain subregistry).

## 2. Landing on Vercel

Import the `landing/` directory as the project root. No build command, no framework.
**First**: replace `https://YOUR-REGISTRY.onrender.com` in `landing/index.html` (3 links) with the real Render URL.

## 3. Makers via tunnel

```sh
npm run agents:up                                    # local agents + Ollama
cloudflared tunnel --url http://127.0.0.1:4175       # gives https://<random>.trycloudflare.com
HIREPROS_PUBLIC_HOST=<random>.trycloudflare.com npm run agents:up   # restart with the tunnel host allowed
```
Then mint agents in the console with endpoint `https://<random>.trycloudflare.com` and taskPath `/agents/<name>`.

## 4. Extension

`./scripts/pack-extension.sh` produces `hirepros-extension.zip`.
Chrome Web Store review typically takes days — for the hackathon, judges can also install the same
zip via `chrome://extensions` → developer mode → load unpacked (unzip first).
After install: open the popup → settings → set the registry URL to the Render origin.
