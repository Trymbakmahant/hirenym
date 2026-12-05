import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './popup.css';

type WalletStatus = {
  configured: boolean; accountId?: string; unlocked: boolean;
  policy: { maxPerPaymentTinybars: string; maxPerDayTinybars: string };
};
const hbar = (tinybars: string) => {
  const n = BigInt(tinybars || '0'), fraction = String(n % 100000000n).padStart(8, '0').replace(/0+$/, '');
  return `${n / 100000000n}${fraction ? '.' + fraction : ''}`;
};
const toTinybars = (hbarAmount: string) => {
  const match = /^(\d+)(?:\.(\d{1,8}))?$/.exec(hbarAmount.trim());
  if (!match) throw Error('Enter a plain HBAR amount like 5 or 0.5.');
  return String(BigInt(match[1]) * 100000000n + BigInt((match[2] ?? '').padEnd(8, '0') || '0'));
};
async function walletMessage<T>(msg: Record<string, unknown>): Promise<T> {
  const response = await chrome.runtime.sendMessage({ kind: 'wallet', ...msg });
  if (!response || response.error) throw Error(response?.error || 'Wallet request failed.');
  return response.data as T;
}
const short = (id?: string) => id ? id : '—';

// Wallet layout inspired by zeni-wallet: a hero balance, a compact action grid,
// then card sections — redrawn in strict plain white/black per HirePros style.
function WalletPanel() {
  const [status, setStatus] = useState<WalletStatus>();
  const [balance, setBalance] = useState<string>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [view, setView] = useState<'main' | 'policy' | 'setup'>('main');
  const [accountId, setAccountId] = useState('');
  const [privateKey, setPrivateKey] = useState('');
  const [passcode, setPasscode] = useState('');
  const [maxPerPayment, setMaxPerPayment] = useState('1');
  const [maxPerDay, setMaxPerDay] = useState('5');
  async function refresh() {
    try {
      const next = await walletMessage<WalletStatus>({ op: 'status' });
      setStatus(next);
      setMaxPerPayment(hbar(next.policy.maxPerPaymentTinybars));
      setMaxPerDay(hbar(next.policy.maxPerDayTinybars));
      if (next.configured) {
        try {
          const b = await walletMessage<{ tinybars: string }>({ op: 'balance' });
          setBalance(hbar(b.tinybars));
        } catch { setBalance('?'); }
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Wallet unavailable.'); }
  }
  useEffect(() => { void refresh(); }, []);
  async function run(action: () => Promise<unknown>, ok: string) {
    setError(''); setNotice('');
    try { await action(); setNotice(ok); setPasscode(''); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Wallet action failed.'); }
  }
  if (!status) return null;

  if (!status.configured || view === 'setup') {
    return <section className="wallet">
      <div className="w-hero">
        <div className="w-balance-label">HEDERA TESTNET WALLET</div>
        <div className="w-setup-note">Import a testnet account to pay agents. The key is encrypted with your passcode and never leaves this browser.</div>
      </div>
      <input value={accountId} onChange={e => setAccountId(e.target.value)} placeholder="Account id · 0.0.12345" autoComplete="off" />
      <input value={privateKey} onChange={e => setPrivateKey(e.target.value)} placeholder="Private key (DER hex)" type="password" autoComplete="off" />
      <input value={passcode} onChange={e => setPasscode(e.target.value)} placeholder="Choose a passcode (6+ characters)" type="password" autoComplete="new-password" />
      <button className="w-primary" onClick={() => void run(async () => {
        await walletMessage({ op: 'setup', accountId, privateKey, passcode });
        setView('main');
      }, 'Wallet ready.')}>Create wallet</button>
      {status.configured && <button className="w-ghost" onClick={() => setView('main')}>Back</button>}
      {error && <p className="w-error">{error}</p>}
    </section>;
  }

  if (view === 'policy') {
    return <section className="wallet">
      <div className="w-hero">
        <div className="w-balance-label">SPENDING POLICY</div>
        <div className="w-setup-note">Payments at or under the per-payment cap sign silently while the session is unlocked. Larger payments always ask for the passcode. The 24h cap is a hard ceiling.</div>
      </div>
      <label className="w-field">Auto-approve up to (HBAR)
        <input value={maxPerPayment} onChange={e => setMaxPerPayment(e.target.value)} inputMode="decimal" />
      </label>
      <label className="w-field">Max per 24h (HBAR)
        <input value={maxPerDay} onChange={e => setMaxPerDay(e.target.value)} inputMode="decimal" />
      </label>
      <button className="w-primary" onClick={() => void run(async () => {
        await walletMessage({ op: 'policy', maxPerPaymentTinybars: toTinybars(maxPerPayment), maxPerDayTinybars: toTinybars(maxPerDay) });
        setView('main');
      }, 'Policy saved.')}>Save policy</button>
      <button className="w-ghost" onClick={() => setView('main')}>Back</button>
      <button className="w-danger" onClick={() => void run(async () => {
        if (confirm('Remove this wallet from the browser? The key is gone unless you backed it up.')) {
          await walletMessage({ op: 'forget' });
          setView('setup');
        }
      }, 'Wallet removed.')}>Remove wallet</button>
      {error && <p className="w-error">{error}</p>}
    </section>;
  }

  return <section className="wallet">
    <div className="w-hero">
      <div className="w-balance-label">TESTNET BALANCE</div>
      <div className="w-balance">{balance === undefined ? '…' : balance}<span className="w-unit"> HBAR</span></div>
      <div className="w-account">
        <span className="w-mono">{short(status.accountId)}</span>
        <span className={`w-lockstate${status.unlocked ? ' on' : ''}`}>{status.unlocked ? 'UNLOCKED' : 'LOCKED'}</span>
      </div>
    </div>

    <div className="w-actions">
      {status.unlocked
        ? <button className="w-action" onClick={() => void run(() => walletMessage({ op: 'lock' }), 'Locked.')}>
            <span className="w-action-icon">■</span><span>Lock</span>
          </button>
        : <button className="w-action" onClick={() => {
            const input = document.getElementById('w-pass') as HTMLInputElement | null;
            input?.focus();
          }}>
            <span className="w-action-icon">▶</span><span>Unlock</span>
          </button>}
      <a className="w-action" href={`https://hashscan.io/testnet/account/${status.accountId}`} target="_blank" rel="noreferrer">
        <span className="w-action-icon">↗</span><span>HashScan</span>
      </a>
      <a className="w-action" href="https://portal.hedera.com" target="_blank" rel="noreferrer">
        <span className="w-action-icon">+</span><span>Faucet</span>
      </a>
      <button className="w-action" onClick={() => setView('policy')}>
        <span className="w-action-icon">≡</span><span>Policy</span>
      </button>
    </div>

    {!status.unlocked && (
      <div className="w-unlock">
        <input id="w-pass" value={passcode} onChange={e => setPasscode(e.target.value)} placeholder="Passcode" type="password" autoComplete="off"
          onKeyDown={e => { if (e.key === 'Enter') void run(() => walletMessage({ op: 'unlock', passcode }), 'Session unlocked for 30 minutes.'); }} />
        <button className="w-primary" onClick={() => void run(() => walletMessage({ op: 'unlock', passcode }), 'Session unlocked for 30 minutes.')}>Unlock session</button>
      </div>
    )}
    {notice && <p className="w-note">{notice}</p>}
    {error && <p className="w-error">{error}</p>}
  </section>;
}

function Popup() {
  const [message, setMessage] = useState('');
  const [shortcut, setShortcut] = useState('Checking shortcut…');
  const [pinned, setPinned] = useState<boolean | null>(null);
  useEffect(() => {
    void chrome.commands.getAll().then(commands => {
      const assigned = commands.find(command => command.name === 'open-hirenym')?.shortcut;
      setShortcut(assigned ? `Shortcut: ${assigned}` : 'No shortcut assigned. Set one in Chrome’s shortcut settings.');
    });
    void chrome.storage.sync.get({ pinLauncher: false }).then(settings => setPinned(!!settings.pinLauncher));
  }, []);
  async function open() {
    try {
      const { error } = await chrome.runtime.sendMessage({ kind: 'open-panel' });
      if (error) { setMessage(error); return; }
      window.close();
    } catch { setMessage('Open a regular web page first.'); }
  }
  async function pin(next: boolean) {
    setPinned(next);
    await chrome.storage.sync.set({ pinLauncher: next });
  }
  const [origin, setOrigin] = useState('http://127.0.0.1:4173');
  const [originSaved, setOriginSaved] = useState('');
  useEffect(() => {
    void chrome.storage.sync.get({ registryOrigin: 'http://127.0.0.1:4173' }).then(s => setOrigin(String(s.registryOrigin)));
  }, []);
  async function saveOrigin() {
    const clean = origin.trim().replace(/\/+$/, '');
    if (!/^https?:\/\/[\w.-]+(?::\d+)?$/.test(clean)) { setOriginSaved('Enter a plain http(s) origin.'); return; }
    await chrome.storage.sync.set({ registryOrigin: clean });
    setOriginSaved('Saved. New panel sessions use this registry.');
  }
  return <main>
    <div className="w-topline"><span className="w-brand">HIREPROS</span>
      <button className="w-open" onClick={open}>Open agent panel</button>
    </div>
    <WalletPanel />
    <details className="w-advanced">
      <summary>Advanced</summary>
      <label className="pin">
        <input type="checkbox" checked={!!pinned} disabled={pinned === null}
          onChange={event => void pin(event.target.checked)} />
        <span><b>Pin assistant button</b><small>Show the HirePros bot in the bottom-right corner of every page. Off: the assistant opens only with the shortcut.</small></span>
      </label>
      <label className="w-field">Registry origin
        <input value={origin} onChange={e => setOrigin(e.target.value)} placeholder="http://127.0.0.1:4173" autoComplete="off" />
      </label>
      <button className="w-ghost" onClick={() => void saveOrigin()}>Save registry</button>
      {originSaved && <p className="w-note">{originSaved}</p>}
      <p className="w-note">{shortcut}</p>
      <button className="w-ghost" onClick={() => void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })}>Shortcut settings</button>
    </details>
    <p role="status" className="w-error">{message}</p>
  </main>;
}
createRoot(document.getElementById('root')!).render(<Popup/>);
