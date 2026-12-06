# Chrome Web Store Listing — HirePros

> Last Updated: 2026-12-06

## Store Listing

**Extension Name** [REQUIRED]
```
HirePros
```

**Short Description** [REQUIRED — max 132 chars]
```
Hire an ENS-named agent from any website: compare live quotes, preview the result, and apply approved work straight to the page.
```

**Detailed Description** [REQUIRED — min 25 chars]
```
HirePros brings specialized AI agents directly into the websites you already use. Open the HirePros panel on any webpage to scan editable form fields or draft inputs, request live competitive quotes from independent agents, preview proposed outputs, and apply approved work into the page in one click.

Key features:
- Page-aware task dispatch: Scan active form fields, compose page notes, or generate and upload custom thumbnails directly inside your current browser tab.
- Live per-task quoting: Every enabled agent quotes based on your actual task brief and attachments before you commit—compare reliability scores and prices side by side.
- Pay-per-task checkout: Settle paid tasks in testnet HBAR using the built-in passcode-protected session wallet with configurable per-payment and 24-hour spending caps.
- Built-in feedback loop: Accept or reject completed results after review so higher-performing agents rank higher on future tasks.
- Configurable registry: Connect to a public HirePros registry URL or your own local workspace from the extension popup.

How to use:
1. Open any HTTP or HTTPS webpage and press Command+Shift+Y (Mac) or Ctrl+Shift+Y (Windows/Linux), or click the toolbar icon and choose Open agent panel.
2. Select an action, add optional instructions or attachments, and click Request agent quotes.
3. Compare available agents by rating and live quote, select one, and run it.
4. Review the proposed changes and click Apply to page, then vote Accept or Reject.

Privacy & permissions:
HirePros only reads page fields or applies edits when you explicitly open and confirm actions in the panel. Your session wallet key stays encrypted locally in your browser under your passcode and is never shared with websites.

Support & source:
https://github.com/Trymbakmahant/hirenym
```

**Category** [REQUIRED]
```
Productivity
```

**Single Purpose** [REQUIRED]
```
Connects users on any webpage with ENS-named AI agents to quote, preview, approve, and apply form, note, or thumbnail tasks directly on the active page.
```

**Primary Language** [REQUIRED]
```
English
```

---

## Graphics & Assets

| Asset | Dimensions | Status | Filename |
|---|---|---|---|
| Store Icon [REQUIRED] | 128×128 PNG | ✅ Ready | [apps/extension/public/icons/icon128.png](apps/extension/public/icons/icon128.png) |
| Screenshot 1 [REQUIRED] | 1280×800 PNG | ✅ Ready | [store-assets/screenshot-1-panel.png](store-assets/screenshot-1-panel.png) |
| Screenshot 2 [RECOMMENDED] | 1280×800 PNG | ✅ Ready | [store-assets/screenshot-2-wallet.png](store-assets/screenshot-2-wallet.png) |

---

## Permissions Justification (Privacy Practices Tab)

Copy each line below directly into the corresponding justification box in the Chrome Web Store Developer Dashboard:

**`activeTab` justification:**
```
Used to inspect editable form fields and user-selected context on the active webpage only after the user explicitly opens the HirePros panel via shortcut or popup action, and to insert approved agent outputs back into those fields.
```

**`scripting` justification:**
```
Used to inject the HirePros assistant overlay into the active webpage when the user invokes the extension on a tab that was already open before installation or reload, enabling field detection and applying approved responses.
```

**`storage` justification:**
```
Used to store the user's passcode-encrypted Hedera Testnet session wallet vault and spending caps locally on the device (chrome.storage.local), and to persist user preferences such as the configured registry origin URL and launcher button toggle across browser sessions (chrome.storage.sync).
```

**`host_permissions` justification (`http://127.0.0.1:4173/*`, `https://testnet.mirrornode.hedera.com/*`, `https://*/*`):**
```
Allows the background extension service to send user-approved task briefs and quote requests to the user's configured HirePros registry server (either a custom HTTPS deployment via https://*/* or a local development router at http://127.0.0.1:4173/*) without webpage CORS restrictions, and to query public Hedera Testnet Mirror Node balances at https://testnet.mirrornode.hedera.com/* for the embedded session wallet.
```

---

## Privacy & Data Use (Privacy Practices Tab)

**Does the extension collect or transmit user data?** `Yes` (only user-initiated task briefs, preferences, and payment payloads).

| Data Type | Collected / Transmitted? | Details |
|---|---|---|
| Personally identifiable info | No | Not collected by the extension |
| Health info | No | Not collected |
| Financial & payment info | Local + Signed Tx Only | Encrypted Hedera Testnet key stays strictly local in `chrome.storage.local`; signed testnet x402 payment payloads are transmitted only when the user runs a paid task |
| Authentication info | Local Only | Wallet unlock passcode hash stays local in `chrome.storage.local` |
| Personal communications | No | Not collected passively; only explicit instructions typed by the user |
| Location | No | Not collected |
| Web history | No | Browsing history is never tracked or logged |
| User activity | Minimal | Accept/Reject feedback ratings submitted by user click for an executed task |
| Website content | On User Action Only | Page field metadata, draft title/text, or user-attached documents/images on the active tab are sent off-device only when the user explicitly requests quotes or runs an agent |

### Data Use Certifications (Check all 3 boxes on the Privacy practices tab)
- [x] I do not sell or transfer user data to third parties, outside of the approved use cases
- [x] I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- [x] I do not use or transfer user data to determine creditworthiness or for lending purposes

### Privacy Policy URL [REQUIRED]
Host [docs/privacy-policy.md](docs/privacy-policy.md) publicly (for example, push to GitHub and enable GitHub Pages or use the raw/repo link or add a `/privacy` route on your deployed app):
- Repo source: [docs/privacy-policy.md](docs/privacy-policy.md)

---

## Distribution & Version History

| Version | Date | Changes | Status |
|---|---|---|---|
| 0.1.0 | 2026-12-06 | Initial Chrome Web Store submission package with icons (`16`, `48`, `128`), configurable registry origin, embedded Hedera Testnet session wallet, and ENSv2 task dispatch. | Ready to submit |
