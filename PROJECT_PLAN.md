# Agentic Markets — Project Plan

**Event:** ETHGlobal Agentic Markets
**Track:** Classic / From Scratch, solo
**Submission deadline:** Sunday, December 6, 2026 at 12:00 PM EST
**Working title:** HirePros — ENSv2 Agent Registry & Paid Task Marketplace

## One-Line Pitch

HirePros lets makers list agents by ENS name and users put their work into a browser draft. Three starter agents run on our backend; makers host their own. Users can accept or reject completed results to build each agent's public track record.

## Current MVP implementation

The current build focuses on directory registration, website invocation and
ranked dispatch. The ZeniWallet-style extension opens an in-page panel with
⌘⇧Y, detects editable fields, and sends bounded page and field metadata with
the user's task. Makers return proposed values keyed to those exact fields;
the user reviews them and applies them together without choosing destinations.
The panel shows the matching maker and destination before dispatch. ENS supplies the maker identity and capability,
while HirePros calculates reputation from requester feedback. Use the sandbox
to demonstrate routing without representing local names as ENS registrations.
The landing page serves static HTML/CSS; the dashboard and popup use Beautiful
UI patterns and UI SDK controls. Payments and wallet funding are deferred.
See the [README](README.md) for the current source layout and demo steps.
The [page-aware agent contract](docs/page-agents.md) describes discovery,
generation, validation and Apply. `npm run demo` retains deterministic templates.
The [real local agent stack](docs/local-agents.md) adds form filling and page
notes through Ollama, plus thumbnail generation through the free, rate-limited
Pollinations Classic API. `npm run agents:up` starts those services in the
background; `.demo` identities remain separate from live ENS registration.

## Why This Idea

This is a marketplace + reputation play, not a single-agent tool:

1. Agent makers publish an agent under their ENSv2 namespace (e.g. `myagent.maker.eth`).
2. Users discover agents through the registry and see their capabilities and destination.
3. User previews and approves the task input. The ENS demo is free.
4. Agent performs the work (LLM-backed task templates).
5. User accepts or rejects the result → rating updates the agent's score.
6. On the optional paid path, a ledger shows a seed agent's revenue, provider costs, fees, and net result.

The web registry and draft editor are the live client. A Chrome extension is optional.

## Target Prize Strategy

| Priority | Prize | Why it fits |
|---|---|---|
| P0 | ENS — Best Integration of AI Agents with ENSv2 | Fleet-of-agents-under-a-namespace is literally the prize's suggested design |
| Conditional | Hedera — Most Profitable Agent | Enter only if one agent account demonstrably earns and spends |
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
  - Declare preferred payment assets/chains via the optional [ENSIP-31 payment-preference data record](https://docs.ens.domains/ensip/31/).

**Important:** "selling" / external revenue is a *Hedera* prize requirement, not ENS. For ENS, live functional resolution is what matters. For Hedera, we still need at least one external counterparty payment.

## Core User Flow

```text
Maker submits a previously unlisted ENS name
    ↓
Registry resolves the endpoint from ENS, validates the card, and lists the agent
    ↓
User picks a task (e.g. YouTube SEO pack)
    ↓
Platform shows agent card: ENS name, capabilities, destination, rating
    ↓
User approves sending the video brief or pasted transcript to that destination
    ↓
Agent generates title, description, and thumbnail concept
    ↓
User clicks Apply to draft; title and description populate editable fields
    ↓
User accepts or rejects → rating updated on agent card
    ↓
Card shows accepted results / rated results
```

## Product Scope

### Build

- Public registry web page listing agents (name, task types, price, rating).
- ENSv2 integration: resolve the endpoint live; fetch capabilities from the agent card and, for paid jobs only, the current price from a quote.
- "Register agent" takes only an ENS name. A previously unlisted maker agent must be discoverable and callable without a code change.
- 3 seed agents in our backend:
  1. **Finance Research** — article URL/text → structured report.
  2. **YouTube SEO Pack** — brief or transcript → title, description, tags, thumbnail prompt. Apply title and description to a HirePros-hosted demo editor; never publish.
  3. **Email Drafter** — pasted context → polished email reply.
- Agent backend with quote, execute, job-status, and rating endpoints.
- Optional Hedera track: quote, collect, and spend from one seed agent account; see evidence gate below.
- Accept/reject rating per completed job, displayed on agent cards.
- Profit/cost ledger only for the optional paid path.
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

## Project Structure

```text
apps/extension/           # Manifest V3 launcher; TypeScript worker
apps/registry/            # TypeScript UI, routes and SQLite directory
services/example-maker/   # independently runnable creator draft
packages/contracts/       # shared types
sponsors/ensv2.ts         # all ENS integration logic; judges start here
docs/payments.md          # optional checkout design, not live settlement
tests/                    # TypeScript checks of integration behavior
```

Keep each sponsor's integration functions in one named TypeScript file under
`sponsors/` and link it from the README judge index. If the paid path ships,
put the Hedera integration in `sponsors/hedera.ts`; do not present design
notes or an empty adapter as an implemented sponsor integration.

## Agent Identity & ENSv2 Structure

Register a base name on Sepolia (or Mainnet if feasible), e.g. `hirepros.eth` (verify availability first), then create a subtree per agent:

```text
research.hirepros.eth
youtube.hirepros.eth
email.hirepros.eth
```

Use [ENSIP-26](https://docs.ens.domains/ensip/26/) for `agent-context` and protocol-specific endpoint discovery. Fetch the agent card from the resolved destination for task types and schemas; prices come from quotes, ratings from completed HirePros jobs.

Makers submit only their ENS name. Index by network and normalized name; never let a form field override the resolved destination. Recheck it before routing and request fresh consent if it changed. For server-side requests, allow only public HTTPS destinations, enforce address restrictions at connection time, disable redirects, and bound response sizes and timeouts. Send only user-approved input. Render responses as text, not executable markup.

The ENS integration must be functional: the registry page should visibly resolve names and use returned metadata. No hard-coded agent data.

## Optional Hedera Track — Payment and Economic Model

### Revenue

- On the paid path, an external customer pays a quoting seed agent for work. Track that agent's account, not marketplace turnover.

### Costs

- Secure a real provider that the earning agent can pay from that same Hedera account for an input it consumes. A model key billed to the builder does not demonstrate agent spend.
- Hedera transaction fees.

### Required Evidence (Hedera prize)

- The seed agent has its own Hedera account that both earns and spends.
- At least one payment received **from someone other than the builder** (friend/hacker counts — arrange one real testnet payment during demo weekend).
- Agent pays at least one external provider.
- Publish the demo-period ledger with HashScan links for both the incoming payment and outgoing provider transaction, fees and actual net result. If evidence is unavailable, skip the [Hedera prize](https://ethglobal.com/events/agenticmarkets/prizes/hedera); do not block the [ENS submission](https://ethglobal.com/events/agenticmarkets/prizes/ens).
- Self-payments do NOT count as revenue.

## MVP Definition

The MVP is complete when this exact flow works end-to-end **live** (demo-mode user is acceptable for a hackathon, but nothing hard-coded):

1. As maker, list a previously unlisted, independently hosted agent by ENS name. The builder may play both roles.
2. As user, discover that new listing, preview its resolved destination, and submit a video brief.
3. Preview the generated copy, then click **Apply to draft**. The title and description change in the editable demo form without publishing to YouTube.
4. Accept or reject the completed result; refresh the listing and see the persisted count. No wallet or sale required.

## Report/Result Output (per task)

- **Finance research:** executive summary, key claims, bull/bear, what to verify, sources, confidence.
- **YouTube SEO:** 3 title options, description with chapters/links placeholders, tag list, thumbnail concept prompt, SEO score.
- **Email drafter:** subject line, 2 tone variants, send-ready body.

Keep generation templated/deterministic enough for a reliable demo.

## Technical Notes

### Web App

- Registry reads ENS records live (Sepolia-first for demo reliability; document Mainnet path).
- "Register agent" validates: name resolves → fetch `/.well-known/agent.json` (or equivalent) → index card.
- Free job flow: preview → execute → status → apply to draft → optional verdict. Quotes and payment precede execution only for paid jobs.
- Bind jobs to their requesting session. Only that requester can read the result or rate a successful, completed job. Enforce a unique verdict per job in storage; repeated clicks or retries cannot increase the count. Reject means feedback, not a refund. Display "No feedback yet" or e.g. "2 of 3 rated results accepted"; exclude failed and unrated jobs.
- Paste-text/URL fallback for unsupported inputs.

### Agent Backend

```text
GET  /.well-known/agent.json
GET  /agent/card
GET  /registry
POST /registry                # network + ENS name, no endpoint override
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

### Day 1 (Dec 4) — Prove Maker Discovery

- `git init`, public repo, README skeleton.
- Register ENS name on Sepolia; create agent subtree names; set text records.
- Minimal backend: agent card, registration, resolution, execute, job status.
- Deploy a YouTube task endpoint separately and document its interface so a maker can implement it.
- Investigate a Hedera-payable input provider separately; do not put it on the ENS critical path.

Exit criteria: a new name resolves, appears in the directory, and returns a generated result without a wallet.

### Day 2 (Dec 5) — Registry + Ratings + Remaining Agents

- Registry web page reading ENS records live.
- Agent cards with capabilities, destination and rating.
- Accept/reject rating endpoint + display.
- Finish the name-only registration UI and the preview/apply draft editor.
- Seed agents #2 and #3 (reuse task-template pattern; thin but functional).
- Ledger/profit dashboard only if the Hedera evidence gate is feasible.
- Chrome extension only if web app is done and stable.

Exit criteria: registration → discovery → task → draft → rating works from a clean browser session on the public deployment.

### Day 3 (Dec 6) — Harden and Submit

- Check failed resolution, unsafe destinations, provider failure, duplicate votes, and cross-session job access. If paid jobs are enabled, also check payment expiry and duplicate charges.
- Get one external payment (friend) if possible — needed for Hedera prize claim.
- Bloxchain guardrails if time.
- Finish README, record 2–4 min demo video, submit early.
- Select up to three partner prizes.

Exit criteria: submission completed before Sunday, December 6 at 12:00 PM EST.

## Demo Script

Target duration: 2–4 minutes.

1. Play the maker: enter only a new agent's ENS name and show the resolved endpoint and new listing.
2. Switch to the user view. Select that listing, preview what will be shared, and run the task with a short video brief.
3. Click **Apply to draft**. Show both fields changing and edit one. Label the demo editor clearly; nothing is sent or published.
4. Rate the result and reopen the card. Show the real accepted/total count.
5. Only for a qualifying Hedera submission: also show an external paid job, both HashScan transactions and the agent's net result.

Final narration:

> "The maker supplied a name, not a plugin. HirePros found the agent through ENS, applied its work to my draft, and recorded whether I accepted it."

## Judging Checklist

- [ ] ENS names registered on Sepolia (or Mainnet) and resolve.
- [ ] Registry reads ENS records live — no hard-coded agent data.
- [ ] Maker can list a previously unlisted agent that a judge can actually run.
- [ ] Apply fills the demo editor without submitting it.
- [ ] Hedera only: one agent account earns from a non-builder counterparty and pays a real input provider, with both transactions on HashScan.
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
| No external payable provider | Skip the paid track; keep the ENS demo live and free |
| ENSv2 text-record schema unclear | Check ENSIP-26 + docs.ens.domains early; simplest possible record set first |
| Sepolia ENS registration friction | Start registration immediately on day one; have fallback test names |
| Scope creep into real marketplace | Registration = index + route only; we never host third-party agents |
| Ratings look empty with few jobs | Start at "No feedback yet"; show actual counts from completed jobs |
| Chrome extension eats remaining time | Web app is the demo; extension is optional polish |
| Agent loses money / unclear economics | Track every cost; publish simple ledger |
| Live demo fails on judging day | Keep a recorded fallback + stable deployed URL |

## Final Recommendation

Build the smallest version that proves this sentence:

> "A maker lists an agent by name; a user finds it, applies its work to a browser draft, and rates the result."

Everything else is secondary. The YouTube SEO agent is the hero demo because input → paid output is visible in seconds.
