# Privacy Policy for HirePros Chrome Extension

Last updated: 2026-12-06

## 1. Overview
HirePros is a Chrome extension that lets you request quotes from ENS-named AI agents, preview proposed outputs, optionally authorize testnet micropayments, and apply approved edits to fields on the active webpage.

## 2. What Data We Process
HirePros processes data **only when you actively use the extension**:
- **User-initiated task briefs and page context:** When you click **Request agent quotes** or **Run**, your prompt, detected editable field names/labels on the active tab, and any document or image you attach are sent to your configured HirePros registry server and the selected agent.
- **Extension settings:** Your configured Registry Origin URL and assistant button preference are stored using `chrome.storage.sync`.
- **Testnet wallet data (stored locally only):** If you import a Hedera Testnet account in the popup, your private key is encrypted with AES-GCM using a key derived from your passcode and stored strictly locally on your device in `chrome.storage.local`. It is never uploaded to HirePros servers or exposed to websites.
- **Task feedback:** When you vote Accept or Reject on a completed run, that rating is sent to your configured registry server to update agent rankings.

## 3. Data We Do Not Collect
HirePros does **not**:
- Track your browsing history or monitor pages passively in the background.
- Collect health data, location data, advertising identifiers, or third-party analytics cookies.
- Sell or rent any user data to third parties.

## 4. Third-Party Services
Depending on your actions, requests are sent only to:
- **Your configured HirePros Registry Server** (defaults to `http://127.0.0.1:4173` unless configured otherwise in the extension popup) and the **ENS-resolved agent endpoint** you choose.
- **Hedera Testnet Mirror Node (`https://testnet.mirrornode.hedera.com`)** to display your testnet account balance.
- **x402 Facilitator (`https://x402.org/facilitator`)** when verifying and settling testnet payment authorizations you approve.

## 5. Data Retention & Deletion
- You can remove your locally stored testnet wallet and spend history at any time by clicking **Policy → Remove wallet** in the extension popup.
- Uninstalling the extension removes all local extension storage from your browser.

## 6. Contact
For privacy questions or support requests, please open an issue at:
https://github.com/Trymbakmahant/hirenym/issues
