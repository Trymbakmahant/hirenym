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
async function wallet<T>(op:string, fields:Record<string,unknown> = {}):Promise<T> {
  const r = await chrome.runtime.sendMessage({kind:'wallet',op,...fields});
  if (!r || r.error) throw Error(r?.error || 'Wallet unavailable.');
  return r.data;
}
function Popup() {
  const [s,setS] = useState<Status>(), [view,setView] = useState<View>('home'), [busy,setBusy] = useState(false);
  const [pass,setPass] = useState(''), [repeat,setRepeat] = useState(''), [secret,setSecret] = useState('');
  const [account,setAccount] = useState(''), [recipient,setRecipient] = useState(''), [amount,setAmount] = useState('');
  const [balance,setBalance] = useState<string>(), [message,setMessage] = useState(''), [error,setError] = useState('');
  const [pinned,setPinned] = useState(false), [origin,setOrigin] = useState(__REGISTRY_ORIGIN__), [bound,setBound] = useState(false);
  const [limit,setLimit] = useState(''), [daily,setDaily] = useState(''), [count,setCount] = useState(10);
  const live = useRef(true);
  function go(v:View) { setView(v); setPass(''); setRepeat(''); setSecret(''); setMessage(''); setError(''); }
  async function refresh() {
    const state = await wallet<Status>('status');
    if (!live.current) return;
    setS(state);
    if (!state.unlocked) { setSecret(''); setBalance(undefined); }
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
  const id = s?.accountId || s?.alias || '';
  const password = (label='Wallet passcode') => <label>{label}<input type="password" autoComplete="off" value={pass} onChange={e=>setPass(e.target.value)} required /></label>;
  const back = <button type="button" className="quiet" onClick={()=>go('home')}>Back to wallet</button>;
  const button = (text:string,action:()=>Promise<void>,style='primary') => <button type="button" className={style} disabled={busy} onClick={()=>void act(action)}>{text}</button>;
  const tasks = s?.tasks || [];
  return <main><header><b className="brand"><span className="mark">H</span> HirePros</b><small className="tag">HEDERA TESTNET</small></header>
    <fieldset className="screen" disabled={busy}>
    {!s ? <h2>Opening wallet…</h2> : !s.configured ? <>
      <small>01 / WALLET IDENTITY</small><h1>{view === 'import' ? 'Bring your wallet.' : view === 'create' ? 'Make it yours.' : 'Your agent wallet.'}</h1>
      {view !== 'import' && view !== 'create' ? <><p>One testnet identity to hire agents, approve HBAR payments and keep track of your work.</p>
        <button className="primary" onClick={()=>go('create')}>Create new wallet</button><button onClick={()=>go('import')}>Import existing wallet</button></> : <>
        <p>{view==='create' ? 'Generate a key on this device. No funds or email required.' : 'Restore a single-key Hedera testnet wallet. Your private key stays on this device.'}</p>
        {view==='import' && <><label>Account ID (optional for ECDSA)<input value={account} onChange={e=>setAccount(e.target.value)} placeholder="0.0.12345" /></label>
          <label>Private key · DER hex<input type="password" value={secret} autoComplete="off" onChange={e=>setSecret(e.target.value)} /></label></>}
        {password('New passcode · 8+ characters')}<label>Confirm passcode<input type="password" value={repeat} onChange={e=>setRepeat(e.target.value)} /></label>
        {button(view==='create'?'Create encrypted wallet':'Import encrypted wallet',async()=>{
          if(pass!==repeat || pass.length<8) throw Error('Enter matching passcodes of at least eight characters.');
          await wallet(view==='create'?'create':'setup',{passcode:pass,accountId:account.trim(),privateKey:secret.trim()});
          go('home'); await refresh(); void readBalance();setMessage('Wallet ready. Back up your key in Wallet settings.');
        })}{back}</>}
    </> : !s.unlocked ? <>
      <small>VAULT / LOCKED</small><h1>Welcome back.</h1><p>Unlock your wallet to view your balance and activity.</p>{password()}
      {button('Unlock wallet',async()=>{await wallet('unlock',{passcode:pass});go('home');await refresh();void readBalance();})}
      {bound && button('Unlock with passkey',async()=>{await wallet('unlock',{passcode:await usePasskey()});go('home');await refresh();void readBalance();},'secondary')}
    </> : s.pending ? <>
      <small>X402 / PAYMENT REQUEST</small><h1>Review payment.</h1><h2>{hbar(s.pending.amount)} HBAR</h2>
      <p>{s.pending.agent}<br/>{s.pending.origin}</p><label>Testnet recipient<code>{s.pending.payTo}</code></label>{BigInt(s.pending.amount)>BigInt(s.policy.maxPerPaymentTinybars) && password()}
      {button('Approve payment',async()=>{await wallet('approve',{id:s.pending!.id,passcode:pass});await refresh();setMessage('Approved. Return to the page.');})}
      {button('Decline',async()=>{await wallet('reject');await refresh();},'secondary')}
    </> : view==='receive' ? <>
      <small>INBOUND / TESTNET ONLY</small><h1>Receive HBAR.</h1><p>{s.accountId?'Send only testnet HBAR to this wallet.':'Send testnet HBAR to this EVM address to activate the account. After funding, refresh the balance for your numeric account ID.'}</p>
      <code>{id}</code>{button('Copy receive address',async()=>{await navigator.clipboard.writeText(id);setMessage('Address copied.');})}{back}
    </> : view==='send' || view==='review' ? <>
      <small>OUTBOUND / HBAR</small><h1>{view==='send'?'Send funds.':'Confirm transfer.'}</h1>
      {view==='send'? <><label>Testnet recipient<input value={recipient} onChange={e=>setRecipient(e.target.value)} placeholder="0.0.12345 or 0x…" /></label>
        <label>Amount in HBAR<input inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="0.00" /></label>
        {button('Review transfer',async()=>{if(!/^(0\.0\.[1-9]\d{0,18}|0x[a-fA-F0-9]{40})$/.test(recipient.trim()) || BigInt(tiny(amount))<=0n) throw Error('Check recipient and amount.');go('review');})}</> :
        <><h2>{hbar(tiny(amount))} HBAR</h2><code>{recipient.trim()}</code><p>Hedera testnet only. Network fee extra (maximum 1 HBAR). Transfers cannot be reversed.</p>{password()}
        {button('Confirm and send',async()=>{const tx=await wallet<string>('send',{recipient:recipient.trim(),amount:tiny(amount),passcode:pass});go('home');setRecipient('');setAmount('');setMessage(`Transfer confirmed: ${tx}`);void readBalance();})}</>}{back}
    </> : view==='settings' || view==='backup' ? <>
      <small>VAULT / CONTROLS</small><h1>{view==='backup'?'Back up your key.':'Wallet settings.'}</h1>
      {view==='backup'? <><p>Anyone with this key can spend your funds. Store it offline with your account ID. Never share it with an agent.</p><code>{id}</code>
        {secret?<><code className="sensitive">{secret}</code><button onClick={()=>go('home')}>Hide key and finish</button></>:<>{password()}{button('Reveal private key',async()=>{setSecret(await wallet<string>('export',{passcode:pass}));})}</>}</> :
        <><button onClick={()=>go('backup')}>Back up private key</button>
        {password('Passcode to enable a device passkey')}{button(bound?'Replace device passkey':'Enable device passkey',async()=>{
          await wallet('unlock',{passcode:pass});await enrollPasskey(id,pass);setBound(true);setMessage('Passkey enabled.');
        },'secondary')}
        <details><summary>Payment limits &amp; tools</summary><label>Re-enter passcode above · HBAR<input value={limit} onChange={e=>setLimit(e.target.value)} /></label>
        <label>Daily x402 limit · HBAR<input value={daily} onChange={e=>setDaily(e.target.value)} /></label>
        {button('Save limits',async()=>{await wallet('policy',{maxPerPaymentTinybars:tiny(limit),maxPerDayTinybars:tiny(daily)});setMessage('Limits saved.');},'secondary')}
        <label className="pin"><input type="checkbox" checked={pinned} onChange={e=>{setPinned(e.target.checked);void chrome.storage.sync.set({pinLauncher:e.target.checked});}}/> Pin field bot on pages</label>
        <label>Registry origin<input value={origin} onChange={e=>setOrigin(e.target.value)}/></label>
        {button('Save registry',async()=>{const u=new URL(origin);if(u.origin!==origin || !(u.protocol==='https:' || origin==='http://127.0.0.1:4173'))throw Error('Use an HTTPS origin or the local registry.');await chrome.storage.sync.set({registryOrigin:origin});setMessage('Registry saved.');},'secondary')}
        {button('Remove wallet from device',async()=>{if(!confirm('Remove the key and task history from this browser? Only continue if you have backed up your key.'))return;await wallet('forget');setBound(false);go('home');await refresh();},'quiet')}</details></>}{back}
    </> : <>
      <section className="balance"><div className="strip"><small>AVAILABLE BALANCE</small><button className="invert" onClick={()=>void readBalance()}>Refresh</button></div>
        <h1>{balance ?? '…'} <em>HBAR</em></h1><code>{s.accountId || 'Not funded yet'}</code></section>
      <div className="actions"><button disabled={!s.accountId} onClick={()=>go('send')}>↗ Send</button><button onClick={()=>go('receive')}>↙ Receive</button></div>
      <button className="launch" onClick={()=>void act(async()=>{const r=await chrome.runtime.sendMessage({kind:'open-panel'});if(r?.error)throw Error(r.error);window.close();})}><small>FIELD BOT / TOOLS</small>Hire an agent <b>↗</b></button>
      <nav><button onClick={()=>{go('settings');setLimit(hbar(s.policy.maxPerPaymentTinybars));setDaily(hbar(s.policy.maxPerDayTinybars));}}>Wallet settings</button>
        {button('Lock',async()=>{await wallet('lock');go('home');await refresh();},'quiet')}</nav>
      <section className="activity"><small>USAGE / THIS DEVICE</small><h2>Task activity</h2>
        <p>{tasks.length} completed · {hbar(String(tasks.reduce((n,t)=>n+BigInt(t.amount),0n)))} HBAR paid in x402</p>
        {!tasks.length?<p className="empty">No tasks yet. Open the field bot on a webpage to hire your first agent.</p>:
          tasks.slice(0,count).map(t=><article key={t.id}><div><strong>{t.skill}</strong><small>{t.agent}</small></div><div>{t.amount==='0'?'Free':`${hbar(t.amount)} HBAR`}<small>{new Date(t.t).toLocaleDateString()}</small></div></article>)}
        {count<tasks.length && <button onClick={()=>setCount(count+10)}>Show more tasks</button>}</section>
    </>}
    </fieldset>{busy && <p role="status">Working…</p>}{error && <p role="alert">{error}</p>}{message && <p role="status">{message}</p>}
  </main>;
}
createRoot(document.getElementById('root')!).render(<Popup/>);
