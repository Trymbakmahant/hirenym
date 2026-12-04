# Agentic Markets — Project Plan

**Event:** ETHGlobal Agentic Markets
**Track:** Classic / From Scratch, solo
**Submission deadline:** Sunday, December 6, 2026 at 12:00 PM EST
**Working title:** HireNym — ENSv2 Agent Registry & Paid Task Marketplace

## One-Line Pitch

A platform where AI agents get ENSv2 names others can find, pay, and rate. We seed it with 3 working agents; external makers register their own agent by pointing an ENSv2 name at their endpoint. Every completed job produces an accept/reject rating, building a reputation layer onchain-addressable identity.

## Why This Idea

This is a marketplace + reputation play, not a single-agent tool:

1. Agent makers publish an agent under their ENSv2 namespace (e.g. `myagent.maker.eth`).
2. Users discover agents through the registry, see capabilities and price.
3. User pays per task via Hedera x402.
4. Agent performs the work (LLM-backed task templates).
5. User accepts or rejects the result → rating updates the agent's score.
6. Ledger shows revenue, provider costs, fees, and profit.

The Chrome extension is the human-facing client. The registry + payment + rating loop is the hackathon innovation.

## Target Prize Strategy

| Priority | Prize | Why it fits |
|---|---|---|
| P0 | ENS — Best Integration of AI Agents with ENSv2 | Fleet-of-agents-under-a-namespace is literally the prize's suggested design |
| P0 | Hedera — Most Profitable Agent | Platform takes a fee per transaction; seed agents prove positive economics |
| P1 | ParticleCS — Best Governed Agentic App | Optional spending limits / approved-provider guardrails |
| Skip | Uniswap | Only if payment conversion is genuinely required |
| Skip | Tachi | Too much unfamiliar infrastructure for a solo build |

Up to three partner prizes can be selected at submission. Do not force integrations that are not essential.

## ENS Prize Requirements (verified from prize page)

- Functional project where ENSv2 clearly improves agent identity/discoverability — not cosmetic.
- Agent names must be **registered on Sepolia or Mainnet and resolve** (Mainnet = bonus).
- Demo must be functional — **no hard-coded values**; the app must read ENS records live.
- Submit with a **link to a working live demo** — a video alone will not qualify.
- Suggested features (bonus, not all required):
  - Manage agents as a **subtree of your namespace** (`task1.yourname.eth`, etc.).
  - **Enhanced Access Control**: delegate record-editing rights to an agent.
  - Publish capabilities/reachability via MCP or A2A.
  - Link name → onchain agent registry entry; list operated accounts with signed consent.
  - Declare preferred payment assets/chains via **text records (ENSIP-26)**.

**Important:** "selling" / external revenue is a *Hedera* prize requirement, not ENS. For ENS, live functional resolution is what matters. For Hedera, we still need at least one external counterparty payment.

## Core User Flow

```text
User opens platform (or Chrome extension)
    ↓
Registry lists agents resolved from ENSv2 names
    ↓
User picks a task (e.g. YouTube SEO pack)
    ↓
Platform shows agent card: ENS name, capabilities, price, rating
    ↓
User approves payment through Hedera x402
    ↓
Agent verifies payment, pays its LLM/provider cost
    ↓
Agent returns structured result
    ↓
User accepts or rejects → rating updated on agent card
    ↓
Ledger shows revenue, costs, fees, net profit
```

## Product Scope

### Build

- Public registry web page listing agents (name, task types, price, rating).
- ENSv2 integration: resolve agent names → endpoint + capabilities + price text records (ENSIP-26). Live, not hard-coded.
- "Register agent" flow: submit ENS name + endpoint URL; platform validates the name resolves and fetches its agent card.
- 3 seed agents in our backend:
  1. **Finance Research** — article URL/text → structured report.
  2. **YouTube SEO Pack** — video URL → title, description, tags, thumbnail prompt. *(hero demo — most visual)*
  3. **Email Drafter** — pasted context → polished email reply.
- Agent backend with quote, execute, job-status, and rating endpoints.
- Hedera testnet payment flow using x402-compatible mechanics.
- At least one external paid input (LLM inference endpoint counts).
- Accept/reject rating per completed job, displayed on agent cards.
- Simple profit/cost ledger or public demo dashboard.
- Chrome extension (Manifest V3) as optional client — side panel triggers tasks on the current page. If time is tight, the web app alone is acceptable; extension is polish.
- README with architecture, setup, economic model, demo instructions.
- 2–4 minute demo video + live demo link.

### Do Not Build

- Autonomous trading.
- Multi-agent fleet orchestration / agent-to-agent negotiation.
- Custom AMM or liquidity hook.
- Bitcoin/Tachi integration.
- ENS subname management platform.
- Full open-ended browsing agent (no arbitrary form-filling / clicking). Tasks are fixed templates.
- WhatsApp voice calling.
- A real two-sided marketplace with many live third-party agents — registration is supported, but seed agents carry the demo.
- More than one payment rail.

## Suggested Architecture

```text
web-app/                    # registry UI + register-agent form + ratings
  registry page
  agent card component
  job/rating views

agent-backend/
  api/
    agent-card            # serves /.well-known/agent.json per agent
    registry              # index of registered agents
    quote
    execute
    job-status
    rate                  # accept/reject → rating
    ledger
  payments/
    hedera-x402
  providers/
    llm-provider          # paid inference input
  tasks/
    finance-research
    youtube-seo
    email-drafter

chrome-extension/          # optional client
  manifest.json
  content-script.js
  background.js
  sidepanel.html
  sidepanel.js
```

## Agent Identity & ENSv2 Structure

Register a base name on Sepolia (or Mainnet if feasible), e.g. `hirenym.eth` (verify availability first), then create a subtree per agent:

```text
research.hirenym.eth
youtube.hirenym.eth
email.hirenym.eth
```

Each name's text records (ENSIP-26) declare:

- Agent endpoint URL.
- Supported task types.
- Price per task.
- Accepted payment asset/network.
- Agent card / registry link.
- Reputation/rating pointer if available.

For third-party makers: "Register agent" = submit their ENS name + endpoint; platform resolves the name live and indexes whatever records it publishes. We do **not** host their agents — their endpoint does the work; we route, pay, and rate.

The ENS integration must be functional: the registry page should visibly resolve names and use returned metadata. No hard-coded agent data.

## Payment and Economic Model

### Revenue

- Users pay the platform/agent per completed task via Hedera x402.
- Platform takes a small fee per transaction (this is the "most profitable agent" story — the platform itself is the profitable agent).

### Costs

- LLM inference per task (paid API endpoint — satisfies "agent pays for its own inputs").
- Hedera transaction fees.

### Required Evidence (Hedera prize)

- Agent/platform has its own Hedera account.
- At least one payment received **from someone other than the builder** (friend/hacker counts — arrange one real testnet payment during demo weekend).
- Agent pays at least one external provider.
- Revenue and costs visible on HashScan / demo ledger.
- Self-payments do NOT count as revenue.

## MVP Definition

The MVP is complete when this exact flow works end-to-end **live** (demo-mode user is acceptable for a hackathon, but nothing hard-coded):

1. Open the registry page → agents resolved live from ENSv2.
2. Pick the YouTube SEO task on a seed agent.
3. See agent card: ENS name, price, rating.
4. Approve Hedera x402 payment.
5. Agent pays its LLM provider.
6. Agent returns the SEO pack.
7. Click accept/reject → rating updates on the agent card.
8. Ledger shows revenue, provider cost, fee, net profit.

## Report/Result Output (per task)

- **Finance research:** executive summary, key claims, bull/bear, what to verify, sources, confidence.
- **YouTube SEO:** 3 title options, description with chapters/links placeholders, tag list, thumbnail concept prompt, SEO score.
- **Email drafter:** subject line, 2 tone variants, send-ready body.

Keep generation templated/deterministic enough for a reliable demo.

## Technical Notes

### Web App

- Registry reads ENS records live (Sepolia-first for demo reliability; document Mainnet path).
- "Register agent" validates: name resolves → fetch `/.well-known/agent.json` (or equivalent) → index card.
- Job flow: quote → pay → execute → status → rate.
- Paste-text/URL fallback for unsupported inputs.

### Agent Backend

```text
GET  /.well-known/agent.json
GET  /agent/card
GET  /registry
POST /v1/tasks/:agent/quote
POST /v1/tasks/:agent/execute
GET  /v1/jobs/:id
POST /v1/jobs/:id/rate        # accept/reject
GET  /v1/ledger/demo
```

Follow current Hedera/x402 docs during implementation — do not hard-code a guessed payment format.

### Payment Flow (x402-style)

1. Client requests quote.
2. Server returns payment requirements.
3. Client submits payment proof.
4. Server verifies on Hedera.
5. Server performs paid work (pays LLM provider).
6. Server returns result + tx references.

### Chrome Extension (optional, timeboxed)

- Manifest V3, side panel, content-script extraction of current page URL/text.
- Sends task to backend, displays result + rating buttons.
- Skip entirely if web app MVP isn't solid — web app is the live demo.

### Bloxchain Guardrails (optional)

Timebox to a few hours: max spend per call, daily budget, approved providers. Only after Hedera + ENS loop is stable.

## Build Plan

### Day 1 (Dec 4) — Prove the Economic + Identity Loop

- `git init`, public repo, README skeleton.
- Register ENS name on Sepolia; create agent subtree names; set text records.
- Hedera testnet account for platform.
- Minimal backend: agent-card, quote, execute, job-status.
- ONE paid task working end-to-end: pick **YouTube SEO** (best demo) or finance research.
- Secure LLM provider key (the paid input).

Exit criteria: one task completes quote → pay → execute → result, with ENS name resolving live.

### Day 2 (Dec 5) — Registry + Ratings + Remaining Agents

- Registry web page reading ENS records live.
- Agent cards with price + rating.
- Accept/reject rating endpoint + display.
- "Register agent" form (submit ENS name + endpoint, validate resolution).
- Seed agents #2 and #3 (reuse task-template pattern; thin but functional).
- Ledger/profit dashboard.
- Chrome extension only if web app is done and stable.

Exit criteria: full flow works from registry → paid task → rating → ledger.

### Day 3 (Dec 6) — Harden and Submit

- Failure states: unpaid, expired payment, provider failure, duplicate request.
- Get one external payment (friend) if possible — needed for Hedera prize claim.
- Bloxchain guardrails if time.
- Finish README, record 2–4 min demo video, submit early.
- Select up to three partner prizes.

Exit criteria: submission completed before Sunday, December 6 at 12:00 PM EST.

## Demo Script

Target duration: 2–4 minutes.

1. Open the registry — show agents resolved live from ENSv2 names.
2. Click the YouTube SEO agent; show its ENS name, price, current rating.
3. Paste a video URL / click run; approve the Hedera payment.
4. Show agent paying its LLM provider (tx on HashScan).
5. Show the generated SEO pack.
6. Click accept → rating increments live on the agent card.
7. Open the ledger: revenue, provider cost, fee, net profit.
8. (If time) show "Register agent" form validating an ENS name.

Final narration:

> "This is a marketplace where agents have ENS names people can find and pay. Every job is paid on Hedera, the agent pays for its own inputs, and accept/reject builds a reputation — all resolving live from ENSv2, no hard-coded data."

## Judging Checklist

- [ ] ENS names registered on Sepolia (or Mainnet) and resolve.
- [ ] Registry reads ENS records live — no hard-coded agent data.
- [ ] Platform/agent has its own Hedera account.
- [ ] At least one payment received (external party for Hedera prize).
- [ ] Agent pays at least one external provider (LLM).
- [ ] Revenue and costs visible onchain / in demo ledger.
- [ ] Self-payments not counted as revenue.
- [ ] Accept/reject rating works and displays.
- [ ] "Register agent" flow validates ENS resolution.
- [ ] Public GitHub repo exists.
- [ ] README explains setup, architecture, economics.
- [ ] Demo video is 2–4 minutes + live demo link works.
- [ ] Up to three partner prizes selected; requirements met.
- [ ] Submission before Sunday, December 6 at 12:00 PM EST.

## Risks and Mitigations

| Risk | Mitigation |
|---|---|
| No external x402 provider/docs unclear | Verify Hedera x402 mechanics on day one; keep manual demo fallback |
| ENSv2 text-record schema unclear | Check ENSIP-26 + docs.ens.domains early; simplest possible record set first |
| Sepolia ENS registration friction | Start registration immediately on day one; have fallback test names |
| Scope creep into real marketplace | Registration = index + route only; we never host third-party agents |
| Ratings look empty with few jobs | Seed demo history is fine, but keep the mechanism real; demo several jobs live |
| Chrome extension eats remaining time | Web app is the demo; extension is optional polish |
| Agent loses money / unclear economics | Track every cost; publish simple ledger |
| Live demo fails on judging day | Keep a recorded fallback + stable deployed URL |

## Final Recommendation

Build the smallest version that proves this sentence:

> "Agents have ENS names anyone can find in a registry, pay per task on Hedera, get rated on accept/reject, and prove profit after paying their own costs — and anyone can register their agent the same way."

Everything else is secondary. The YouTube SEO agent is the hero demo because input → paid output is visible in seconds.
