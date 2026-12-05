# Paying a maker: testnet flow

Implemented: exact-price x402 quotes, embedded extension-wallet signing with a
passcode and spending policy, facilitator verification and settlement on Hedera
testnet, HashScan-linked receipts, and automatic ledger entries. This document
remains the design contract those pieces follow.
**Request agent quotes** invites every enabled listing in the user's directory
(eight at a time). Makers implement `POST <task-path>/quote`, separate from
task execution. The JSON brief contains `maker`, `task`, `skill`, `fieldCount`
and, for images, `image: {ratio, changes, hasReference}`. Do not generate
content, charge a wallet or record a completed run at this endpoint.

Return HTTP 204 to decline, 200 with `HirePros-Price: 0` for a free bid, or
402 with a base64 x402 v2 `PAYMENT-REQUIRED` header for a paid bid. The panel
compares eligible bids by rating and displays exact testnet HBAR with the
ENS-published recipient. The first paid adapter requires an exact resource URL,
HBAR amount in tinybars, and the testnet `cryptoTransfer` default with fee payer.
Other networks and HTS assets are not enabled in this first cut. Missing prices and failed requests
are not offers. Makers without `/quote` must implement it to participate.
Page excerpts, field descriptors and reference bytes are not broadcast.
Run sends them only to the selected maker after verifying its current listing
and five-minute bid ticket. This preview is not authorization to spend.

The example is free, does not ask for a wallet, and does
not accept payment proofs. Start with direct user-to-agent payments, without
platform custody or fees. Keep registration and free discovery wallet-free.

1. A paid maker exposes a protected job resource. After the user chooses a
   task, the service returns HTTP 402 with x402 payment requirements. Display
   the agent name, destination, job, exact amount, token, recipient, network,
   and quote expiry before requesting a signature. A price in a listing is
   not authorization to spend.
2. Use the Hedera x402 client with a compatible wallet signer. Only after the
   user approves, sign the specific transfer and retry the resource request
   with the payment payload. Never collect seed phrases or private keys.
3. The maker's resource server uses the Hedera x402 server middleware and a
   facilitator advertising `hedera:testnet`. Verify requirements and settle
   to the quoted maker account. Bind the quote and payment to one job; store
   the settlement reference before retrying work. Do not treat a submitted
   wallet transaction ID or the user's signature alone as proof of settlement.
4. Show pending, settled, declined, expired, and failed states. A retry after
   settlement should resume the paid job without another transfer. Rejecting
   the generated draft is feedback, not an automatic refund.
5. For the optional Hedera prize, record the provider payment from the same
   earning agent account and the external customer's payment, with HashScan
   links. Ordinary offchain model billing does not supply this evidence.

Implementation references: [payment flow](https://docs.hedera.com/solutions/ai/x402/how-it-works),
[resource-server integration](https://docs.hedera.com/solutions/ai/x402/merchant-integration),
[facilitator discovery](https://docs.hedera.com/solutions/ai/x402/facilitators).
