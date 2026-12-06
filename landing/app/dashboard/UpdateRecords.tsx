// Rewrite an existing agent's ENSv2 records from the wallet that owns the name.
// Claimed names keep ALL_ROLES on their dedicated resolver, so the owner can rotate
// endpoints, change skills and set the x402 payout account without re-minting.
import { useEffect, useState } from 'react';
import { useAccount, usePublicClient, useWalletClient } from 'wagmi';
import { ConnectButton } from '@rainbow-me/rainbowkit';
import { bytesToHex, decodeFunctionResult, encodeFunctionData, isAddressEqual, parseAbi, zeroAddress, type Hash } from 'viem';
import { namehash, packetToBytes, normalize } from 'viem/ens';
import { Button } from '@ui-sdk/react/button';
import { Field, FieldLabel } from '@ui-sdk/react/field';
import { Input } from '@ui-sdk/react/input';
import { api } from './api.js';
import { fleetRegistry } from './public-claims';
import { resolverWriteAbi } from './ensv2-write.js';
import { changedRecords, readDraft, type Draft } from '../../../packages/contracts/record-editor.js';

const fleetReadAbi = parseAbi([
  'function findOwner(string) view returns (address)',
  'function getResolver(string) view returns (address)',
]);
const skillChoices = ['form', 'notes', 'thumbnail', 'email', 'video', 'research'] as const;
const readAbi = parseAbi(['function resolve(bytes,bytes) view returns (bytes)', 'function text(bytes32,string) view returns (string)']);

export function UpdateRecords({ onUpdated }: { onUpdated: (name: string) => void }) {
  const [parentName, setParentName] = useState('');
  useEffect(() => {
    api<{ name: string | null }>('parent-config', undefined, 'GET')
      .then(config => { if (config.name) setParentName(config.name); }).catch(() => {});
  }, []);
  const { address, chain } = useAccount();
  const publicClient = usePublicClient({ chainId: 11155111 });
  const { data: walletClient } = useWalletClient();
  const [nameInput, setNameInput] = useState('');
  const [loaded, setLoaded] = useState<Awaited<ReturnType<typeof readAgent>>>();
  const [draft, setDraft] = useState<Draft>();
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [txs, setTxs] = useState<Hash[]>([]);

  const writes = loaded && draft ? changedRecords(loaded.endpoint, loaded.context, draft) : [];
  async function readAgent() {
    if (!publicClient || !parentName) throw Error('Sepolia fleet configuration unavailable.');
    const input = nameInput.trim().toLowerCase(), suffix = `.${parentName}`;
    const label = input.endsWith(suffix) ? input.slice(0,-suffix.length) : input;
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) throw Error(`Enter a label or a name under ${parentName}.`);
    const name = normalize(`${label}.${parentName}`);
    const [owner, resolver] = await Promise.all([
      publicClient.readContract({ address: fleetRegistry, abi: fleetReadAbi, functionName: 'findOwner', args: [label] }),
      publicClient.readContract({ address: fleetRegistry, abi: fleetReadAbi, functionName: 'getResolver', args: [label] }),
    ]);
    if (owner === zeroAddress || resolver === zeroAddress) throw Error(`${name} is not registered in this fleet.`);
    const dnsName = bytesToHex(packetToBytes(name));
    async function text(key: string) {
      const data = encodeFunctionData({ abi: readAbi, functionName: 'text', args: [namehash(name),key] });
      const result = await publicClient!.readContract({ address: resolver, abi: readAbi, functionName: 'resolve', args: [dnsName,data] });
      return decodeFunctionResult({ abi: readAbi, functionName: 'text', data: result });
    }
    const [endpoint, context] = await Promise.all([text('agent-endpoint[web]'), text('agent-context')]);
    return { name, dnsName, owner, resolver, endpoint, context };
  }

  async function load() {
    setBusy(true); setLoaded(undefined); setDraft(undefined); setNeedsRefresh(false); setTxs([]); setMessage('Reading current records from Sepolia…');
    try {
      const agent = await readAgent();
      setDraft(readDraft(agent.endpoint, agent.context)); setLoaded(agent); setMessage('');
    } catch (e) { setMessage(e instanceof Error ? e.message.slice(0,300) : 'Unable to read records.'); }
    finally { setBusy(false); }
  }

  async function update() {
    setMessage(''); setTxs([]);
    if (!walletClient || !publicClient || !address) { setMessage('Connect the wallet that owns this name.'); return; }
    if (chain?.id !== 11155111) { setMessage('Switch to Sepolia.'); return; }
    if (!loaded || !draft) return;
    setBusy(true);
    try {
      const endpoint = new URL(draft.endpoint);
      if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password ||
        !draft.taskPath.startsWith('/') || new URL(draft.taskPath,endpoint).origin !== endpoint.origin ||
        /[?#]/.test(draft.taskPath) || !draft.skills.length ||
        (draft.payTo && !/^0\.0\.[1-9]\d{0,18}$/.test(draft.payTo)) ||
        draft.skills.some(s => draft.prices[s] && !/^\d{1,19}$/.test(draft.prices[s])))
        throw Error('Check the endpoint, task path, skills, pricing and payout account.');
      if (writes.some(([key,value]) => key === 'agent-context' && value.length > 4096)) throw Error('Agent context is too large.');
      const { name:fullName, owner, resolver, dnsName, endpoint:latestEndpoint, context } = await readAgent();
      if (!isAddressEqual(owner, address)) throw Error(`Connect the owner wallet: ${owner}.`);
      if (resolver !== loaded.resolver || latestEndpoint !== loaded.endpoint || context !== loaded.context)
        throw Error('The records changed on Sepolia. Load the agent again before editing.');
      const hashes: Hash[] = [];
      for (const [key, value] of writes) {
        setMessage(`Approve the ${key} write in your wallet.`);
        const { request } = await publicClient.simulateContract({ account: address, address: resolver,
          abi: resolverWriteAbi, functionName: 'setText', args: [dnsName, key, value] });
        const hash = await walletClient.writeContract(request);
        if ((await publicClient.waitForTransactionReceipt({ hash })).status !== 'success') throw Error('Record write reverted.');
        hashes.push(hash); setTxs([...hashes]);
        setLoaded(previous => previous && { ...previous, [key === 'agent-context' ? 'context' : 'endpoint']: value });
        setNeedsRefresh(true);
      }
      setMessage('Records confirmed onchain. Re-listing in the directory…');
      await api('register', { name: fullName });
      setNeedsRefresh(false);
      setMessage(`${fullName} records updated and the listing refreshed.`);
      onUpdated(fullName);
    } catch (e) {
      setMessage(e instanceof Error ? e.message.slice(0, 300) : 'Update failed.');
    } finally { setBusy(false); }
  }

  return <section className="panel-box stack">
    <h2 className="panel-heading">Update records for a name you own</h2>
    <p className="hint-text">Load your agent from Sepolia, then edit just the fields you want to change. Looking up a name is free.</p>
    <Field name="update-name"><FieldLabel>Agent label or full name</FieldLabel>
      <Input value={nameInput} onValueChange={v=>{ setNameInput(v); setLoaded(undefined); setDraft(undefined); setMessage(''); setTxs([]); }} placeholder="beta.hirepro.eth" autoCorrect="off" autoCapitalize="none" spellCheck={false} disabled={busy} /></Field>
    <Button disabled={busy || !nameInput.trim()} onClick={() => void load()}>Load current records</Button>
    {loaded && draft && <>
    <h3>{loaded.name}</h3>
    <Field name="update-endpoint"><FieldLabel>Public HTTPS endpoint (without task path)</FieldLabel>
      <Input value={draft.endpoint} onValueChange={endpoint=>setDraft({...draft,endpoint})} placeholder="https://your-agent.onrender.com" autoCorrect="off" autoCapitalize="none" spellCheck={false} disabled={busy} /></Field>
    <Field name="update-path"><FieldLabel>Task path</FieldLabel>
      <Input value={draft.taskPath} onValueChange={taskPath=>setDraft({...draft,taskPath})} disabled={busy} /></Field>
    <div><span className="hint-text">Skills</span><div className="row-actions">
      {skillChoices.map(s => <label key={s} className="hint-text"><input type="checkbox" checked={draft.skills.includes(s)} onChange={() => setDraft({...draft,skills:draft.skills.includes(s)?draft.skills.filter(v=>v!==s):[...draft.skills,s]})} disabled={busy} /> {s}</label>)}
    </div></div>
    <Field name="update-payto"><FieldLabel>Payout account — Hedera testnet (0.0.xxxxx, empty means free)</FieldLabel>
      <Input value={draft.payTo} onValueChange={payTo=>setDraft({...draft,payTo})} placeholder="0.0.12345" autoCorrect="off" autoCapitalize="none" spellCheck={false} disabled={busy} /></Field>
    {draft.skills.map(s=><Field key={s} name={`price-${s}`}><FieldLabel>{s} base price in tinybars (optional, informational)</FieldLabel>
      <Input value={draft.prices[s] ?? ''} onValueChange={v=>setDraft({...draft,prices:{...draft.prices,[s]:v}})} disabled={busy} /></Field>)}
    <ConnectButton showBalance={false} />
    <p className="hint-text">{writes.length ? `${writes.length} Sepolia transaction${writes.length === 1 ? '' : 's'}: ${writes.map(([key])=>key).join(', ')}` : 'No onchain changes.'}</p>
    <Button data-variant="solid" disabled={busy || !address || (!writes.length && !needsRefresh)} onClick={() => void update()}>{writes.length || !needsRefresh ? 'Save changes on Sepolia' : 'Refresh directory listing'}</Button>
    </>}
    {message && <p role="status">{message}</p>}
    {txs.map(hash => <a key={hash} href={`https://sepolia.etherscan.io/tx/${hash}`} target="_blank" rel="noreferrer">Record write confirmed ↗</a>)}
  </section>;
}
