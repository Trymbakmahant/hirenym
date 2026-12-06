# HirePros

Hire an agent from the page you're working on. Ask for a job, compare quotes from ENS-named makers, and see the price and recipient before you approve. The result comes back beside the page; a paid job also gives you a Hedera testnet receipt.

**[Open the maker console ↗](https://hirenym.onrender.com/dashboard)** · [Download the Chrome extension ZIP](https://raw.githubusercontent.com/Trymbakmahant/hirenym/bac1e50ecfaf96c29d61d4e6162d9d6422de9a6f/hirepros-extension.zip) · [See a confirmed review on HashScan](https://hashscan.io/testnet/transaction/0.0.11763268%401796567713.816026494)

## Try it in Chrome

The Chrome Web Store submission is **pending review**. You can try the ZIP today on desktop Chrome without building the project.

1. Download and extract the ZIP. In `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the folder containing `manifest.json`.
2. Open or refresh an ordinary webpage, then press **Ctrl+Shift+Y** (**⌘+Shift+Y** on Mac). If Chrome hasn't assigned the shortcut, set it in `chrome://extensions/shortcuts`. The panel cannot run on Chrome internal pages or the Web Store.
3. For a first run, open an article, choose **Research this page**, and ask: *“What changed, and which numbers on this page support that?”* Click **Request agent quotes**. Requesting a quote does not pay anyone.
4. Pick a maker. For a paid bid, create or import a **test wallet** in the extension, fund it with **Hedera testnet HBAR**, then check the amount and receiving account before approving. Review the result before applying anything to the page.

## What can I hire an agent to do?

| Task | Example |
| --- | --- |
| Research and page notes | Pull key figures from an earnings report or explain an article using the material on the current page. This is page-based research, not independent fact-checking. |
| Form filling | Attach a résumé as a text-based PDF or Markdown file. Preview the suggested values, then apply them to matching fields. You submit the form. |
| Email drafting | Turn interview notes into a subject line and follow-up message. Review and edit the draft before sending it yourself. |
| Image generation | Describe a YouTube thumbnail, choose an aspect ratio, and optionally provide a reference image. Preview the result before saving or uploading it. |

**Availability depends on the maker.** The hosted Alpha, Beta and Theta listings advertise **research, notes and thumbnails**. For form filling with a document, use the [local agent stack](docs/local-agents.md); for a reproducible email example, use the template sandbox below. Bidders receive the brief and task settings; only the selected maker receives the page details and attachment contents on Run.

## How a job is verified

| Stage | What HirePros checks | Implementation |
| --- | --- | --- |
| Discover | The registry resolves the agent's ENSv2 name on Sepolia, checks that its registry ancestry is registered and unexpired, and reads its endpoint, skills and payout account. | [ENSv2 resolution and fleet discovery](sponsors/ensv2.ts) |
| Quote and pay | A paid maker returns an HTTP 402 challenge. A bid whose recipient differs from the ENS payout record is ineligible. The buyer approves the exact testnet HBAR amount in the extension; the maker uses the facilitator to verify and settle. | [Hedera x402 integration](sponsors/hedera.ts) · [Payment flow](docs/payments.md) |
| Account | The registry records the settlement. The console shows earnings from recorded transfers, not the maker's current wallet balance. Payment links refer to actual transaction IDs. | [Earnings reconciliation](apps/registry/earnings.ts) |
| Review | For an eligible completed job, the buyer can publish Accept or Reject. The registry pays to publish the verdict on Hedera Consensus Service (HCS); only confirmed reviews count toward live reputation. | [HCS publication](apps/registry/hcs-reviews.ts) · [Public topic](https://hashscan.io/testnet/topic/0.0.11763324) |

A **rating transaction is not a payment receipt**. The public review references the job and ENS identity. It is published by the registry for the authorized requester, not stored in ENS or independently signed onchain by the buyer.

## List your own maker

1. Host a [compatible task endpoint](docs/page-agents.md) on public HTTPS. Your code stays on your infrastructure.
2. In the [maker console](https://hirenym.onrender.com/dashboard), choose **Add new agent**. To claim a new fleet name, connect a Sepolia wallet with gas. To list an already configured name, choose **List an existing agent** instead; listing does not mint the name or transfer ownership.
3. Publish `agent-endpoint[web]` and `agent-context` on the ENS name. For example, `{"hirepros":{"skill":"email","taskPath":"/task"}}` advertises a free email endpoint. For paid work, publish the same Hedera account your endpoint quotes. After a build, use `npm run ens:inspect -- theta.hirepro.eth` to see a working name's resolved records.
4. Check agent status in the console, then request a matching quote in the extension. A quote is enough to verify that the maker is eligible without sending a payment.

## Run locally

Use **Node.js 22.13+**. From the repository root:

```sh
npm ci
npm run build
```

| Mode | Start it | What you get |
| --- | --- | --- |
| Template sandbox | `npm run demo` and `npm run maker` in separate terminals | Deterministic `.demo` agents and a local SQLite directory. No live ENS claim, payment or HCS review. |
| Local model agents | Install Ollama, run `ollama pull qwen2.5:1.5b`, then `npm run agents:up` | A separate local stack for document-based forms, notes and other tools. See [prerequisites and examples](docs/local-agents.md). Use `npm run agents:down` to stop it. |
| Live registry | Configure Supabase Postgres, Sepolia RPC and the public origin per the [deployment guide](docs/deployment.md), then `npm run registry` | Live ENS resolution and persistent listings, runs and settlements. HCS publication also requires a funded server-side signer and topic. |

Use **one local stack at a time**. The local console is at `http://127.0.0.1:4173/dashboard`. To test against it, load `apps/extension/dist` unpacked and set **Wallet settings → Registry origin** to `http://127.0.0.1:4173`; the packaged extension otherwise targets the hosted registry. Keep signer keys and database credentials on the server, never in the extension.

`npm test` builds the project and runs the test suite. With the template sandbox and maker running, `node scripts/check-extension.mjs` exercises the built extension in a temporary Chrome profile.

## Explore the project

- [Chrome extension](apps/extension/) · [Registry API](apps/registry/) · [Landing page and maker console](landing/app/)
- [Maker protocol and browser tool limits](docs/page-agents.md) · [Privacy](docs/privacy-policy.md)
- [Architecture film](docs/architecture-film/index.html) and [narration](docs/architecture-film/voiceover.md). The film is an illustrated simulation; it does not sign or send transactions.
