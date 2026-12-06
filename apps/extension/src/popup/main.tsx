import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { TaskEntry } from '../background/wallet.js';
import { enrollPasskey, usePasskey } from './passkey.js';
import './popup.css';

type View = 'home' | 'create' | 'import' | 'receive' | 'send' | 'review' | 'settings' | 'backup';
type Status = {configured:boolean; unlocked:boolean; alias?:string; accountId?:string; tasks:TaskEntry[];
  policy:{maxPerDayTinybars:string;maxPerPaymentTinybars:string};
  pending?:{id:string;amount:string;payTo:string;agent:string;origin:string}};
const hbar = (v: string) => {
  const n = BigInt(v), f = String(n % 100000000n).padStart(8,'0').replace(/0+$/,'');
  return `${n/100000000n}${f ? '.'+f : ''}`;
};
function tiny(v: string) {
  const m = /^(\d{1,11})(?:\.(\d{1,8}))?$/.exec(v.trim());
  if (!m) throw Error('Use a positive HBAR amount with up to eight decimal places.');
  return String(BigInt(m[1])*100000000n+BigInt((m[2] || '').padEnd(8,'0')));
}
const ADDRESS_RE = /^(0\.0\.[1-9]\d{0,18}|0x[a-fA-F0-9]{40})$/;
async function wallet<T>(op:string, fields:Record<string,unknown> = {}):Promise<T> {
  const r = await chrome.runtime.sendMessage({kind:'wallet',op,...fields});
  if (!r || r.error) throw Error(r?.error || 'Wallet unavailable.');
  return r.data;
}
const gearIcon = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
  </svg>
);
function Popup() {
  const [s,setS] = useState<Status>(), [view,setView] = useState<View>('home'), [busy,setBusy] = useState(false);
  const [pass,setPass] = useState(''), [repeat,setRepeat] = useState(''), [secret,setSecret] = useState('');
  const [usePhrase,setUsePhrase] = useState(true), [preview,setPreview] = useState(''), [lastWord,setLastWord] = useState('');
  const [account,setAccount] = useState(''), [recipient,setRecipient] = useState(''), [amount,setAmount] = useState('');
  const [balance,setBalance] = useState<string>(), [message,setMessage] = useState(''), [error,setError] = useState('');
  const [pinned,setPinned] = useState(false), [origin,setOrigin] = useState(__REGISTRY_ORIGIN__), [bound,setBound] = useState(false);
  const [limit,setLimit] = useState(''), [daily,setDaily] = useState(''), [count,setCount] = useState(10);
  const live = useRef(true);
  function go(v:View) { setView(v); setPass(''); setRepeat(''); setSecret(''); setPreview(''); setLastWord(''); setMessage(''); setError(''); }
  async function refresh() {
    const state = await wallet<Status>('status');
    if (!live.current) return;
    setS(state);
    if (state.configured && !state.unlocked) { setSecret(''); setBalance(undefined); }
    return state;
  }
  async function readBalance() {
    try { const b = await wallet<{tinybars:string;accountId?:string}>('balance'); setBalance(hbar(b.tinybars)); await refresh(); }
    catch { setBalance('Unavailable'); }
  }
  useEffect(() => {
    live.current = true;
    void refresh().then(state => { if (state?.unlocked) void readBalance(); }).catch(e => setError(e.message));
    void chrome.storage.sync.get({pinLauncher:false,registryOrigin:__REGISTRY_ORIGIN__}).then(x => {setPinned(!!x.pinLauncher);setOrigin(String(x.registryOrigin));});
    void chrome.storage.local.get('walletPasskey').then(x => setBound(!!x.walletPasskey));
    const timer = window.setInterval(() => { void refresh().catch(() => {}); },5000);
    return () => {live.current = false; window.clearInterval(timer);};
  },[]);
  async function act(fn:()=>Promise<void>) {
    if (busy) return;
    setBusy(true);setError('');setMessage('');
    try { await fn(); } catch(e) {setError(e instanceof Error ? e.message : 'Action failed.');}
    finally {setPass('');setRepeat('');setBusy(false);}
  }
  function openSettings() {
    if (!s) return;
    if (view === 'settings' || view === 'backup') { go('home'); return; }
    go('settings');
    setLimit(hbar(s.policy.maxPerPaymentTinybars));
    setDaily(hbar(s.policy.maxPerDayTinybars));
  }
  const id = s?.accountId || s?.alias || '';
  const password = (label='Wallet passcode', autoFocus = false) => (
    <label>{label}<input type="password" autoComplete="off" autoFocus={autoFocus} value={pass} onChange={e=>setPass(e.target.value)} required /></label>
  );
  const back = <button type="button" className="quiet" onClick={()=>go('home')}>Back to wallet</button>;
  const button = (text:string,action:()=>Promise<void>,style='primary',submit=false,off=false) => (
    <button type={submit ? 'submit' : 'button'} className={style} disabled={busy||off} onClick={submit ? undefined : ()=>void act(action)}>{text}</button>
  );
  const tasks = s?.tasks || [];
  const recipientCheck = !recipient.trim() ? '' : ADDRESS_RE.test(recipient.trim()) ? 'ok' : 'bad';
  const canOpenSettings = Boolean(s?.configured && s.unlocked);
  const inSettings = view === 'settings' || view === 'backup';
  return <main><header><b className="brand"><span className="mark">H</span> HirePros</b><div className="hd-right"><small className="tag">HEDERA TESTNET</small>{canOpenSettings && (
    <button type="button" className="icon-btn" onClick={openSettings} aria-label="Wallet settings" aria-current={inSettings ? 'page' : undefined} title="Wallet settings">
      {gearIcon}<span className="sr-only">Wallet settings</span>
    </button>
  )}</div></header>
    <fieldset className="screen" disabled={busy}>
    {!s ? <h2>Opening wallet…</h2> : !s.configured ? <>
      <small>01 / WALLET IDENTITY</small><h1>{view === 'import' ? 'Bring your wallet.' : view === 'create' ? 'Make it yours.' : 'Your agent wallet.'}</h1>
      {view !== 'import' && view !== 'create' ? <><p>One testnet identity to hire agents, approve HBAR payments and keep track of your work.</p>
        {button('Create new wallet',async()=>{const phrase=await wallet<string>('generate-phrase');go('create');setAccount('');setUsePhrase(true);setSecret(phrase);})}<button onClick={()=>{go('import');setAccount('');}}>Import existing wallet</button></> : (
        <form className="screen" onSubmit={e=>{e.preventDefault();void act(async()=>{
          const fields = {credential:secret.trim(),accountId:account.trim(),phrase:usePhrase};
          if (!preview) {
            const identity = await wallet<{walletAccount?:string;walletAlias?:string}>('preview-import',fields);
            setPreview(identity.walletAccount || identity.walletAlias!);
            return;
          }
          if (view==='create' && lastWord.trim().toLowerCase() !== secret.split(' ').at(-1)) throw Error('Check the last word of your written backup.');
          if(pass!==repeat || pass.length<8) throw Error('Enter matching passcodes of at least eight characters.');
          await wallet('setup',{...fields,passcode:pass});
          go('home'); await refresh(); void readBalance();setMessage('Wallet ready.');
        });}}>
          {!preview ? view==='create' ? <>
            <p>Write these 12 words down in order. Anyone with them can spend your funds. The phrase is shown only here and is not saved.</p>
            <code className="sensitive" data-recovery-phrase>{secret}</code>
          </> : <>
            <label>Restore with<span className="restore-select"><select value={usePhrase?'phrase':'key'} onChange={e=>{setUsePhrase(e.target.value==='phrase');setSecret('');setError('');}}>
              <option value="phrase">Recovery phrase</option><option value="key">Private key</option></select></span></label>
            <label>{usePhrase?'English recovery phrase · 12 or 24 words':'Private key · DER or raw hex'}<input type="password" required value={secret} autoComplete="off" spellCheck={false} onChange={e=>setSecret(e.target.value)} /></label>
            <label>Testnet account ID {usePhrase?'(optional for ECDSA)':'(required for raw keys)'}<input value={account} aria-describedby="account-help" onChange={e=>setAccount(e.target.value)} placeholder="0.0.12345" /></label>
            <p id="account-help">{usePhrase?'Enter your public account ID to verify the match, or compare the derived ECDSA address yourself. Use the first standard account with no extra seed passphrase.':'A raw key does not say which key type it uses. We look up the public account ID to identify the type and check the match. Your private key stays on this device.'}</p>
          </> : <>
            <p>{account.trim()?'Verified against testnet account:':'Derived wallet address:'}</p><code>{preview}</code>
            {view==='create' && <label>Confirm word 12 from your backup<input value={lastWord} onChange={e=>setLastWord(e.target.value)} type="password" autoComplete="off" required /></label>}
            {password('New passcode · 8+ characters')}<label>Confirm passcode<input type="password" value={repeat} onChange={e=>setRepeat(e.target.value)} required /></label>
          </>}
          {button(!preview?(view==='create'?'I wrote down the phrase':'Verify wallet'):(view==='create'?'Create encrypted wallet':'Import encrypted wallet'),async()=>{},'primary',true)}{back}
        </form>
      )}
    </> : !s.unlocked ? (
      <form className="screen" onSubmit={e=>{e.preventDefault();void act(async()=>{await wallet('unlock',{passcode:pass});go('home');await refresh();void readBalance();});}}>
        <small>VAULT / LOCKED</small><h1>Welcome back.</h1>{password('Wallet passcode', true)}
        {button('Unlock wallet',async()=>{},'primary',true)}
        {bound && button('Unlock with passkey',async()=>{await wallet('unlock',{passcode:await usePasskey()});go('home');await refresh();void readBalance();},'secondary')}
      </form>
    ) : s.pending ? (
      <form key={s.pending.id} className="screen" onSubmit={e=>{e.preventDefault();const confirmedLarge=new FormData(e.currentTarget).has('large');void act(async()=>{await wallet('approve',{id:s.pending!.id,confirmedLarge});window.close();await refresh();});}}>
        <small>X402 / PAYMENT REQUEST</small><h1>Review payment.</h1><h2>{hbar(s.pending.amount)} HBAR</h2>
        <p>{s.pending.agent}<br/>{s.pending.origin}</p><label>Testnet recipient<code>{s.pending.payTo}</code></label>{BigInt(s.pending.amount)>BigInt(s.policy.maxPerPaymentTinybars) && <label><input type="checkbox" name="large" required /> I confirm this payment is above my usual limit.</label>}
        {button('Approve payment',async()=>{},'primary',true)}
        {button('Decline',async()=>{await wallet('reject',{id:s.pending!.id});window.close();await refresh();},'secondary')}
      </form>
    ) : view==='receive' ? <>
      <small>INBOUND / TESTNET ONLY</small><h1>Receive HBAR.</h1><p>{s.accountId?'Send only testnet HBAR to this wallet.':'Send testnet HBAR to this EVM address to activate the account. After funding, refresh the balance for your numeric account ID.'}</p>
      <code>{id}</code>{button('Copy Hedera address',async()=>{await navigator.clipboard.writeText(id);setMessage('Hedera address copied.');})}{back}
    </> : view==='send' || view==='review' ? (
      <form className="screen" onSubmit={e=>{e.preventDefault();void act(async()=>{
        if (view === 'send') {
          if(!ADDRESS_RE.test(recipient.trim())) throw Error('Enter a valid testnet recipient: 0.0.xxxxx or a 0x EVM address.');
          if(BigInt(tiny(amount))<=0n) throw Error('Enter a positive HBAR amount.');
          go('review'); return;
        }
        const tx=await wallet<string>('send',{recipient:recipient.trim(),amount:tiny(amount),passcode:pass});
        go('home');setRecipient('');setAmount('');setMessage(`Transfer confirmed: ${tx}`);void readBalance();
      });}}>
        <small>OUTBOUND / HBAR</small><h1>{view==='send'?'Send funds.':'Confirm transfer.'}</h1>
        {view==='send'? <><label>Testnet recipient<input value={recipient} onChange={e=>setRecipient(e.target.value)} placeholder="0.0.12345 or 0x…" required /></label>
          {recipientCheck && <small className={`field-check ${recipientCheck}`}>{recipientCheck==='ok' ? 'Valid testnet address.' : 'Not a valid address — use 0.0.xxxxx or a 0x EVM address.'}</small>}
          <label>Amount in HBAR<input inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="0.00" required /></label>
          {button('Review transfer',async()=>{},'primary',true,recipientCheck==='bad')}</> :
          <><h2>{hbar(tiny(amount))} HBAR</h2><code>{recipient.trim()}</code><p>Hedera testnet only. Network fee extra (maximum 1 HBAR). Transfers cannot be reversed.</p>{password('Wallet passcode', true)}
          {button('Confirm and send',async()=>{},'primary',true)}</>}{back}
      </form>
    ) : view==='backup' ? (
      <form className="screen" onSubmit={e=>{e.preventDefault();if(!secret)void act(async()=>{setSecret(await wallet<string>('export',{passcode:pass}));});}}>
        <small>VAULT / RECOVERY</small><h1>Back up your key.</h1>
        <p>Anyone with this key can spend your funds. Store it offline with your account ID. Never share it with an agent.</p><code>{id}</code>
        {secret?<><code className="sensitive">{secret}</code><button type="button" onClick={()=>go('home')}>Hide key and finish</button></>:<>{password('Wallet passcode', true)}{button('Reveal private key',async()=>{},'primary',true)}</>}
        {back}
      </form>
    ) : view==='settings' ? <>
      <small>VAULT / CONTROLS</small><h1>Wallet settings.</h1>
      <div className="setting-card">
        <h3>Security &amp; recovery</h3>
        <button type="button" onClick={()=>go('backup')}>Back up private key</button>
        <form className="screen" onSubmit={e=>{e.preventDefault();void act(async()=>{
          await wallet('unlock',{passcode:pass});await enrollPasskey(id,pass);setBound(true);setMessage('Passkey enabled.');
        });}}>
          {password('Passcode to enable a device passkey')}
          {button(bound?'Replace device passkey':'Enable device passkey',async()=>{},'secondary',true)}
        </form>
      </div>
      <form className="setting-card" onSubmit={e=>{e.preventDefault();void act(async()=>{
        await wallet('policy',{maxPerPaymentTinybars:tiny(limit),maxPerDayTinybars:tiny(daily)});setMessage('Limits saved.');
      });}}>
        <h3>Spending limits</h3>
        <p>Review every payment. Amounts above your usual limit need an extra confirmation.</p>
        <label>Usual per-payment limit · HBAR<input inputMode="decimal" value={limit} onChange={e=>setLimit(e.target.value)} required /></label>
        <label>Daily x402 limit · HBAR<input inputMode="decimal" value={daily} onChange={e=>setDaily(e.target.value)} required /></label>
        {button('Save limits',async()=>{},'secondary',true)}
      </form>
      <form className="setting-card" onSubmit={e=>{e.preventDefault();void act(async()=>{
        const u=new URL(origin);if(u.origin!==origin || !(u.protocol==='https:' || origin==='http://127.0.0.1:4173'))throw Error('Use an HTTPS origin or the local registry.');
        await chrome.storage.sync.set({registryOrigin:origin});setMessage('Registry saved.');
      });}}>
        <h3>Field bot &amp; registry</h3>
        <label className="pin"><input type="checkbox" checked={pinned} onChange={e=>{setPinned(e.target.checked);void chrome.storage.sync.set({pinLauncher:e.target.checked});}}/> Pin field bot on pages</label>
        <label>Registry origin<input value={origin} onChange={e=>setOrigin(e.target.value)} required /></label>
        {button('Save registry',async()=>{},'secondary',true)}
      </form>
      <div className="setting-card">
        <h3>Reset device wallet</h3>
        {button('Remove wallet from device',async()=>{if(!confirm('Remove the key and task history from this browser? Only continue if you have backed up your key.'))return;await wallet('forget');setBound(false);go('home');await refresh();},'danger')}
      </div>
      {back}
    </> : <>
      <section className="balance"><div className="strip"><small>AVAILABLE BALANCE</small><button className="invert" onClick={()=>void readBalance()}>Refresh</button></div>
        <h1>{balance ?? '…'} <em>HBAR</em></h1><code>{s.accountId || 'Not funded yet'}</code></section>
      <div className="actions"><button disabled={!s.accountId} onClick={()=>go('send')}>↗ Send</button><button onClick={()=>go('receive')}>↙ Receive</button></div>
      <button className="launch" onClick={()=>void act(async()=>{const r=await chrome.runtime.sendMessage({kind:'open-panel'});if(r?.error)throw Error(r.error);window.close();})}><small>FIELD BOT / TOOLS</small>Hire an agent <b>↗</b></button>
      <nav><span></span>{button('Lock',async()=>{await wallet('lock');go('home');await refresh();},'quiet')}</nav>
      <section className="activity"><small>USAGE / THIS DEVICE</small><h2>Task activity</h2>
        <p>{tasks.length} completed · {hbar(String(tasks.reduce((n,t)=>n+BigInt(t.amount),0n)))} HBAR paid in x402</p>
        {!tasks.length?<p className="empty">No tasks yet. Open the field bot on a webpage to hire your first agent.</p>:
          tasks.slice(0,count).map(t=><article key={t.id} className="task-card">
            <div className="task-head">
              <div><strong>{t.skill}</strong><small>{t.agent}</small></div>
              <div className="task-right">{t.amount==='0'?'Free':`${hbar(t.amount)} HBAR`}<small>{new Date(t.t).toLocaleDateString()}</small></div>
            </div>
            {(t.txId || t.verdict || t.hcsTxId) && (
              <div className="task-links">
                {t.verdict && <span className={`verdict-tag ${t.verdict}`}>{t.verdict === 'accept' ? 'Accepted ✓' : 'Rejected ✕'}</span>}
                {t.txId && (
                  <button type="button" className="tx-btn" title={t.txId} onClick={()=>void chrome.tabs.create({url:`https://hashscan.io/testnet/transaction/${encodeURIComponent(t.txId!)}`})}>
                    {`Tx: ${t.txId} ↗`}
                  </button>
                )}
                {t.hcsTxId && <button type="button" className="tx-btn" onClick={()=>void chrome.tabs.create({url:`https://hashscan.io/testnet/transaction/${encodeURIComponent(t.hcsTxId!)}`})}>HCS review ↗</button>}
              </div>
            )}
          </article>)}
        {count<tasks.length && <button onClick={()=>setCount(count+10)}>Show more tasks</button>}</section>
    </>}
    </fieldset>{busy && <p role="status">Working…</p>}{error && <p role="alert">{error}</p>}{message && <p role="status">{message}</p>}
  </main>;
}
createRoot(document.getElementById('root')!).render(<Popup/>);
