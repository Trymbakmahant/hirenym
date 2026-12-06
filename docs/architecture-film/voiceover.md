# Architecture voiceover | Anatomy of one job

## ElevenLabs narration

We just saw the job from the buyer's side. Now let's follow the request behind the screen. It starts in the Chrome extension, with the article and one instruction: research this page.

How does HirePros know where to send it? The registry resolves Theta's name on E N S version two, on Sepolia. The maker's records give it the endpoint, the skills, and the Hedera account that should get paid.

The registry asks for a quote. Theta replies with an H T T P four-oh-two challenge: half an H-bar. If the recipient differs from the E N S record, the bid never reaches the buyer.

Clicking Pay opens the extension wallet. The buyer checks the amount and recipient, then signs on their device. The registry forwards the signed request. It never sees the private key.

Theta asks the facilitator to verify the payment before doing the work. Once the result is ready, the facilitator settles the transfer on Hedera testnet. The result and the transaction ID travel back to the page.

That transaction ID connects the two views. The registry indexes the settlement in Postgres for the maker's earnings dashboard. The maker can open HashScan to check the transfer independently.

There's a separate path for reputation. With reviews enabled, the registry checks the completed job and pays to publish the buyer's verdict to Hedera Consensus Service. The message ties the verdict back to the same E N S name.

## Recording cues (do not narrate)

| Time without audio | Picture |
| --- | --- |
| 0:00 | Cut from the product dashboard to the moving extension-to-registry signal. |
| 0:11 | ENS lookup and return; pause your voice briefly on the payout account. |
| 0:25 | Maker quote returns to the registry, then to the buyer. |
| 0:38 | Wallet approval; only the signed request travels. |
| 0:49 | Verification, execution, settlement, then delivery. |
| 1:03 | Follow the settlement into the ledger and owner dashboard. |
| 1:15 | A separate, sponsored HCS message; end at 1:27. |

Use an even pace, approximately 145-155 words per minute. The silent cut is 87 seconds.
Use **Load voice** to play a local ElevenLabs audio file; the film stretches its overall duration to the track, not to individual spoken words.
**F** fullscreen, **H** hide/show controls, **Space** play/pause, **R** rewind, arrow keys step between scenes.
This is an offline illustration: no wallet access, network calls, or transactions.
