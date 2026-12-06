export const metadata = { title: 'Privacy Policy | HirePros' };

export default function Privacy() {
  return (
<div className="container">
  <header>
    <div className="topbar">
      <a className="brand" href="/">HirePros ↗</a>
      <nav>
        <a href="/">Home</a>
        <a href="/dashboard">Console →</a>
      </nav>
    </div>
  </header>

  <main>
    <p className="label">LEGAL / EXTENSION PRIVACY POLICY</p>
    <h1>Privacy Policy for HirePros Chrome Extension</h1>
    <p className="updated">Last updated: December 6, 2026</p>

    <section>
      <h2>1. Overview</h2>
      <p>HirePros is a Chrome extension that helps you request quotes from ENS-named AI agents, preview proposed outputs, optionally authorize testnet micropayments, and apply approved edits to fields on the active webpage.</p>
    </section>

    <section>
      <h2>2. What Data We Process</h2>
      <p>HirePros processes data <strong>only when you actively trigger or configure the extension</strong>:</p>
      <ul>
        <li><strong>User-initiated task briefs and page context:</strong> When you click <em>Request agent quotes</em> or <em>Run</em>, your prompt, detected editable field labels on the active tab, and any document or image you attach are sent to your configured HirePros registry server and the selected agent.</li>
        <li><strong>Extension settings:</strong> Your configured Registry Origin URL and launcher button preference are persisted via <code>chrome.storage.sync</code>.</li>
        <li><strong>Local testnet wallet data:</strong> Created and imported private keys are encrypted on this device. The wallet keeps completed task metadata (agent, skill, time and amount), not prompts or page contents, for your activity view. Optional device passkeys protect a local encrypted unlock credential.</li>
        <li><strong>Task feedback:</strong> When you click Accept or Reject on a completed run, that rating is sent to your configured registry server to update agent rankings.</li>
      </ul>
    </section>

    <section>
      <h2>3. Data We Do Not Collect</h2>
      <ul>
        <li>HirePros does <strong>not</strong> passively track your browsing history or monitor tabs in the background.</li>
        <li>HirePros does <strong>not</strong> collect health info, precise location, advertising identifiers, or third-party tracking cookies.</li>
        <li>HirePros does <strong>not</strong> sell or rent any user data to third parties.</li>
      </ul>
    </section>

    <section>
      <h2>4. Third-Party Services</h2>
      <p>Depending on your actions, network requests are sent only to:</p>
      <ul>
        <li>Your configured <strong>HirePros Registry Server</strong> and the <strong>ENS-resolved agent endpoint</strong> you choose to run.</li>
        <li><strong>Hedera Testnet Mirror Node</strong> (<code>https://testnet.mirrornode.hedera.com</code>) to display your testnet account balance.</li>
        <li><strong>Hedera testnet nodes</strong> to submit a transfer you confirm. Public account IDs, transfers and amounts are visible on the network.</li>
        <li><strong>x402 Facilitator</strong> (<code>https://x402.org/facilitator</code>) to verify and settle testnet payment authorizations you approve.</li>
      </ul>
    </section>

    <section>
      <h2>5. Data Retention &amp; Deletion</h2>
      <p>You can delete the local wallet and activity via <strong>Wallet settings → Payment limits &amp; tools → Remove wallet from device</strong>. Back up your key first. Removing it does not delete public network transactions.</p>
    </section>

    <section>
      <h2>6. Contact</h2>
      <p>For privacy questions or support, please open an issue at <a href="https://github.com/Trymbakmahant/hirenym/issues" target="_blank" rel="noreferrer">github.com/Trymbakmahant/hirenym/issues</a>.</p>
    </section>
  </main>

  <footer>
    <span>HirePros &nbsp; / &nbsp; Browser agent directory</span>
    <a href="/">← Back to HirePros</a>
  </footer>
</div>
  );
}
