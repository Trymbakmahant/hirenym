import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from '@ui-sdk/react/button';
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

function WalletPanel() {
  const [status, setStatus] = useState<WalletStatus>();
  const [balance, setBalance] = useState<string>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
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
  if (!status.configured) {
    return <fieldset className="setting"><legend>Hedera testnet wallet</legend>
      <p className="hint">Import a testnet account to pay agents. The key is encrypted with your passcode and never leaves this browser.</p>
      <input value={accountId} onChange={e => setAccountId(e.target.value)} placeholder="Account id · 0.0.12345" autoComplete="off" />
      <input value={privateKey} onChange={e => setPrivateKey(e.target.value)} placeholder="Private key (DER hex)" type="password" autoComplete="off" />
      <input value={passcode} onChange={e => setPasscode(e.target.value)} placeholder="Choose a passcode (6+ characters)" type="password" autoComplete="new-password" />
      <button onClick={() => void run(() => walletMessage({ op: 'setup', accountId, privateKey, passcode }), 'Wallet ready.')}>Create wallet</button>
      {error && <p className="warn">{error}</p>}
    </fieldset>;
  }
  return <fieldset className="setting"><legend>Hedera testnet wallet</legend>
    <p className="hint">
      <b>{status.accountId}</b> · {balance === undefined ? 'checking…' : `${balance} HBAR`} · {status.unlocked ? 'unlocked' : 'locked'}
      {' · '}<a href={`https://hashscan.io/testnet/account/${status.accountId}`} target="_blank" rel="noreferrer">HashScan ↗</a>
    </p>
    {status.unlocked
      ? <button onClick={() => void run(() => walletMessage({ op: 'lock' }), 'Wallet locked.')}>Lock session</button>
      : <>
          <input value={passcode} onChange={e => setPasscode(e.target.value)} placeholder="Passcode" type="password" autoComplete="off" />
          <button onClick={() => void run(() => walletMessage({ op: 'unlock', passcode }), 'Session unlocked for 30 minutes.')}>Unlock session</button>
        </>}
    <p className="hint">Spending policy — payments at or under the per-payment cap sign silently while the session is unlocked. Larger payments always ask for the passcode. The 24h cap is a hard ceiling.</p>
    <label className="hint">Auto-approve up to (HBAR)<input value={maxPerPayment} onChange={e => setMaxPerPayment(e.target.value)} inputMode="decimal" /></label>
    <label className="hint">Max per 24h (HBAR)<input value={maxPerDay} onChange={e => setMaxPerDay(e.target.value)} inputMode="decimal" /></label>
    <button onClick={() => void run(() => walletMessage({ op: 'policy', maxPerPaymentTinybars: toTinybars(maxPerPayment), maxPerDayTinybars: toTinybars(maxPerDay) }), 'Policy saved.')}>Save policy</button>
    <button className="danger" onClick={() => void run(async () => {
      if (confirm('Remove this wallet from the browser? The key is gone unless you backed it up.')) await walletMessage({ op: 'forget' });
    }, 'Wallet removed.')}>Remove wallet</button>
    {notice && <p className="hint">{notice}</p>}
    {error && <p className="warn">{error}</p>}
  </fieldset>;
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
  return <main><small>FIELD TOOLS / 01</small><h1>HirePros ↗</h1><p>Best-ranked ENS agent, right on this page.</p>
    <Button onClick={open}>Open agent panel</Button>
    <p className="hint">{shortcut}</p>
    <button onClick={() => void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })}>Shortcut settings</button>
    <WalletPanel />
    <fieldset className="setting"><legend>Settings</legend>
      <label className="pin">
        <input type="checkbox" checked={!!pinned} disabled={pinned === null}
          onChange={event => void pin(event.target.checked)} />
        <span><b>Pin assistant button</b><small>Show the HirePros bot in the bottom-right corner of every page. Off: the assistant opens only with the shortcut.</small></span>
      </label>
    </fieldset>
    <p role="status">{message}</p></main>;
}
createRoot(document.getElementById('root')!).render(<Popup/>);
