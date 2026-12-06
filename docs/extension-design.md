# HirePros extension design

The toolbar is a Hedera testnet wallet, not the public maker dashboard. Create an
ECDSA wallet locally or import a single-key DER backup. A new key has an EVM
receive address immediately; funding that alias on testnet activates its numeric
account. No HBAR is needed for free tasks. Export the DER key in Wallet settings
and store it offline with the account ID, not in a webpage or an agent prompt.
Passcode unlock works offline; compatible WebAuthn PRF authenticators can also
unlock the vault after enrollment. Passkeys do not replace a backup of the key.

The home screen shows HBAR, Send, Receive, the field bot launcher and completed
task usage for this local wallet. It does not sync activity across devices or
claim that the registry cookie authenticates a Hedera account. Task history
stores only skill, agent, run ID, time and settled amount. Private keys and
passcodes are never requested by the in-page panel. Review x402 approvals in
the toolbar; the separate Send flow reviews amount, recipient and network fee
before a passcode-confirmed testnet transfer.

Use these two design references for extension work:

- [Beautiful UI](https://www.beautifului.dev/): the pixel-wave activity indicator
  and recommendation card pattern. The bot shares the dashboard's local
  LoadingState adaptation; see [attribution](../THIRD_PARTY_NOTICES.md).
- [UI SDK](https://ui-sdk.dev/): accessible interaction primitives. The workspace
  size control uses `@ui-sdk/core/toggle`, and the toolbar popup uses native controls.
  Bundle these locally; do not load scripts or styles from either site on user pages.

By default nothing floats on the page: the shortcut (or the toolbar action)
opens the workspace to compose a task, request bids, select a maker, run, and
review. The toolbar popup's **Wallet settings → Payment limits & tools → Pin field bot** setting keeps the bot
visible in the bottom-right corner as a click launcher for users who prefer it.
Show controls for the current step only, while preserving privacy notices and
errors. Minimize without losing a running task. Expand to access the full
workspace, including the standalone image upload and description tools.
Changing size is a view preference, not permission to run an agent, share a
result, or modify a page.
