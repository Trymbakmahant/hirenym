# Paying a maker: proposed testnet flow

Price previews are implemented; checkout and settlement are design only.
Find best agent compares up to five enabled skill matches by smoothed acceptance score.
Local makers are free. For live makers the registry sends a read-only HEAD to
their ENS-resolved task URL without a brief. A maker can answer 402 with the
x402 v2 base64 `PAYMENT-REQUIRED` header. The panel shows the first supported
exact offer in token atomic units with asset and network; it does not guess token
decimals. POST-only challenges or unavailable prices show "Quote unavailable",
never "Free". This preview is not a binding checkout quote.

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
