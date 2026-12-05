# HirePros: judge runbook and evidence gaps

## ENSv2: ship this first

The [ENS prize](https://ethglobal.com/events/agenticmarkets/prizes/ens) requires
real registered and resolving Sepolia or Mainnet agent names, meaningful identity
or discovery, no hard-coded demo values, and a working live link (not video only).
Mainnet is a bonus. A fleet subtree and delegated record-edit rights are ways to
show ENSv2 depth, not extra mandatory checkboxes.

1. Use the [ENSv2 Sepolia deployment](https://docs.ens.domains/ensv2/tutorial-app-developers/)
   to register a real parent and create real agent subnames using an authorized
   wallet. The demo does not mint names for you. Fund gas and registration per
   the deployment docs. Publish a public HTTPS maker before setting its records.
2. Set `agent-endpoint[web]` and `agent-context` ([ENSIP-26](https://docs.ens.domains/ensip/26/)).
   Example context shape (replace placeholders; not a deployed agent):
   `{"hirepros":{"skill":"notes","taskPath":"/agents/notes","hederaTestnetPayTo":"<maker-account>"}}`.
   The recipient is a HirePros field endorsed by the name controller, not proof
   that the Hedera account signed consent, nor an ENSIP-31 payment preference.
3. `npm run build`; set `SEPOLIA_RPC_URL`; `npm run ens:inspect -- <agent-name>`
   (prints the per-level `getState` lifecycle and registration expiry);
   use `npm run registry` (not `demo` or `agents:up`) and register by name.
   Listing is permissionless. Users cannot override the endpoint or recipient.
   To list a whole fleet at once, use *Discover a fleet* with the parent name:
   the registry scans the parent's ENSv2 subregistry events and lists every
   live subname publishing valid agent records.
4. Show the same name resolving again at quote/run time. Demonstrate changing
   a record through the ENS wallet: a stale selection should not send the task
   to a different destination. If the subname expires or is unregistered,
   resolution fails the `getState` lifecycle check and the agent cannot be
   routed even while its text records still resolve. Compare two real makers,
   run a free job, review the result, rate it once, then show the new
   acceptance counts.
5. Deploy a judge-accessible live frontend, live-mode registry and makers.
   Current services bind to loopback; front them with trusted TLS proxies.
   The unpacked extension currently targets localhost:4173; a hosted extension
   demo needs its worker URL and manifest permission configured for the public
   registry, not a link to a judge's own localhost. Test from another machine.

## Hedera: exact testnet quote (implemented)

Set all three `HEDERA_NOTES_*` values on a **separately running maker**:
its public numeric Hedera testnet account, its price in tinybars (100,000,000
per HBAR), and its exact public notes task URL. Set the same recipient in ENS.
Start with `npm run agents` after building. A TLS reverse proxy may need to
set backend Host to `127.0.0.1:4175`. No signing key is needed to quote.
The `.demo` directory is free by default and does not authenticate paid names.

The opted-in notes maker reads `/supported` on the official testnet facilitator,
requires an exact `hedera:testnet` kind and fee payer, builds requirements with
`@x402/hedera`, and encodes the x402 v2 challenge with `@x402/core`. The registry
checks endpoint, network, native HBAR asset, amount and recipient against the
resolved identity. Its five-minute bid ticket covers the displayed quote; it is
not a signed transfer. Paid execution currently stops before registry dispatch.
The maker independently returns 402 at its task endpoint; it does not accept
payment proofs yet. Free tasks and offchain requester feedback remain usable.

## To qualify for Most Profitable Agent (not implemented/proven)

The [Hedera prize](https://ethglobal.com/events/agenticmarkets/prizes/hedera)
requires an agent account that earns from a **non-builder** counterparty for work
and pays for a real input; a demo-period revenue/cost ledger with HashScan
transactions; a public repo explaining setup, architecture and economics; and a
video <=5 minutes showing earning and spending. Mainnet revenue is a bonus.

Implement explicit wallet approval, a protected job with fresh requirements,
facilitator verification/settlement, idempotent fulfillment, and receipts before
inviting another team to buy. Persist job ID, direction, amount, asset, network,
counterparty, purpose and confirmed transaction ID. Reconcile on HashScan and
show revenue minus costs for the same asset/period, excluding top-ups. Buy an
actual paid input (e.g. data or inference) from the agent account. A free model,
free thumbnail or builder's own second wallet is not the required evidence.
Never simulate revenue or put keys in the registry or browser bundle.

Official [Hedera scheme](https://docs.hedera.com/solutions/ai/x402/exact-scheme)
and [facilitators](https://docs.hedera.com/solutions/ai/x402/facilitators).
