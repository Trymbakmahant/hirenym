// Rewrite an existing agent's ENSv2 records from the wallet that owns the name.
// Claimed names keep ALL_ROLES on their dedicated resolver, so the owner can rotate
// endpoints, change skills and set the x402 payout account without re-minting.
import { useEffect, useState } from 'react';
import { useAccount, usePublicClient, useWalletClient } from 'wagmi';
import { ConnectButton } from '@rainbow-me/rainbowkit';
import { isAddressEqual, zeroAddress, type Address, type Hash } from 'viem';
import { packetToBytes, normalize } from 'viem/ens';
import { bytesToHex, parseAbi } from 'viem';
import { Button } from '@ui-sdk/react/button';
import { Field, FieldLabel } from '@ui-sdk/react/field';
import { Input } from '@ui-sdk/react/input';
import { api } from './api.js';
import { fleetRegistry } from './public-claims';
import { resolverWriteAbi } from './ensv2-write.js';

const fleetReadAbi = parseAbi([
  'function findOwner(string) view returns (address)',
  'function getResolver(string) view returns (address)',
]);
const skillChoices = ['form', 'notes', 'thumbnail', 'email', 'video', 'research'] as const;

export function UpdateRecords({ onUpdated }: { onUpdated: (name: string) => void }) {
  const [parentName, setParentName] = useState('');
  useEffect(() => {
    api<{ name: string | null }>('parent-config', undefined, 'GET')
      .then(config => { if (config.name) setParentName(config.name); }).catch(() => {});
  }, []);
  const { address, chain } = useAccount();
  const publicClient = usePublicClient();
  const { data: walletClient } = useWalletClient();
  const [nameInput, setNameInput] = useState('');
  const [endpoint, setEndpoint] = useState('');
  const [taskPath, setTaskPath] = useState('/task');
  const [skills, setSkills] = useState<string[]>(['notes']);
  const [payTo, setPayTo] = useState('');
  const [baseTinybars, setBaseTinybars] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [txs, setTxs] = useState<Hash[]>([]);

  const endpointValid = /^https:\/\/[^\s/$.?#].\S*$/.test(endpoint);
  const payToValid = /^0\.0\.[1-9]\d{0,18}$/.test(payTo) || payTo === '';
  const pathValid = taskPath.startsWith('/') && !taskPath.includes('?') && !taskPath.includes('#');

  function toggleSkill(skill: string) {
    setSkills(current => current.includes(skill) ? current.filter(s => s !== skill) : [...current, skill]);
  }

  async function update() {
    setMessage(''); setTxs([]);
    if (!walletClient || !publicClient || !address) { setMessage('Connect the wallet that owns this name.'); return; }
    if (chain?.id !== 11155111) { setMessage('Switch to Sepolia.'); return; }
    if (!endpointValid || !payToValid || !pathValid || !skills.length) { setMessage('Check the endpoint, task path, skills and payout account.'); return; }
    setBusy(true);
    try {
      if (!parentName) throw Error('Fleet parent is not configured on this registry.');
      const raw = nameInput.trim().toLowerCase().replace(new RegExp(`\\.${parentName}$`), '');
      if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(raw)) throw Error('Enter the agent label, e.g. alpha.');
      const fullName = normalize(`${raw}.${parentName}`);
      const [owner, resolver] = await Promise.all([
        publicClient.readContract({ address: fleetRegistry, abi: fleetReadAbi, functionName: 'findOwner', args: [raw] }),
        publicClient.readContract({ address: fleetRegistry, abi: fleetReadAbi, functionName: 'getResolver', args: [raw] }),
      ]);
      if (owner === zeroAddress || resolver === zeroAddress) throw Error(`${fullName} is not registered in this fleet.`);
      if (!isAddressEqual(owner as Address, address)) throw Error(`This name belongs to ${owner}. Connect that wallet instead.`);
      const pricing = baseTinybars && /^\d{1,19}$/.test(baseTinybars)
        ? Object.fromEntries(skills.map(s => [s, { baseTinybars }])) : undefined;
      const context = JSON.stringify({ hirepros: {
        ...(skills.length === 1 ? { skill: skills[0] } : { skills }), taskPath,
        ...(payTo ? { hederaTestnetPayTo: payTo } : {}), ...(pricing ? { pricing } : {}),
      } });
      if (context.length > 4096) throw Error('Agent context is too large.');
      const dnsName = bytesToHex(packetToBytes(fullName));
      const writes: [string, string][] = [['agent-endpoint[web]', endpoint], ['agent-context', context]];
      const hashes: Hash[] = [];
      for (const [key, value] of writes) {
        setMessage(`Approve the ${key} write in your wallet.`);
        const { request } = await publicClient.simulateContract({ account: address, address: resolver as Address,
          abi: resolverWriteAbi, functionName: 'setText', args: [dnsName, key, value] });
        const hash = await walletClient.writeContract(request);
        if ((await publicClient.waitForTransactionReceipt({ hash })).status !== 'success') throw Error('Record write reverted.');
        hashes.push(hash); setTxs([...hashes]);
      }
      setMessage('Records confirmed onchain. Re-listing in the directory…');
      await api('register', { name: fullName });
      setMessage(`${fullName} records updated and the listing refreshed.`);
      onUpdated(fullName);
    } catch (e) {
      setMessage(e instanceof Error ? e.message.slice(0, 300) : 'Update failed.');
    } finally { setBusy(false); }
  }

  return <section className="panel-box stack">
    <h2 className="panel-heading">Update records for a name you own</h2>
    <p className="hint-text">Rewrite the endpoint or agent-context record — for example to start charging x402 payouts. Two Sepolia transactions signed by the owner wallet; no re-mint, no gas for the name itself.</p>
    <ConnectButton showBalance={false} />
    <Field name="update-name"><FieldLabel>Agent label or full name</FieldLabel>
      <Input value={nameInput} onValueChange={setNameInput} placeholder="alpha" autoCorrect="off" autoCapitalize="none" spellCheck={false} disabled={busy} /></Field>
    <Field name="update-endpoint"><FieldLabel>Public HTTPS endpoint (without task path)</FieldLabel>
      <Input value={endpoint} onValueChange={setEndpoint} placeholder="https://your-agent.onrender.com" autoCorrect="off" autoCapitalize="none" spellCheck={false} disabled={busy} /></Field>
    <Field name="update-path"><FieldLabel>Task path</FieldLabel>
      <Input value={taskPath} onValueChange={setTaskPath} disabled={busy} /></Field>
    <div><span className="hint-text">Skills</span><div className="row-actions">
      {skillChoices.map(s => <label key={s} className="hint-text"><input type="checkbox" checked={skills.includes(s)} onChange={() => toggleSkill(s)} disabled={busy} /> {s}</label>)}
    </div></div>
    <Field name="update-payto"><FieldLabel>Payout account — Hedera testnet (0.0.xxxxx, empty means free)</FieldLabel>
      <Input value={payTo} onValueChange={setPayTo} placeholder="0.0.12345" autoCorrect="off" autoCapitalize="none" spellCheck={false} disabled={busy} /></Field>
    <Field name="update-price"><FieldLabel>Base price per skill in tinybars (optional, informational)</FieldLabel>
      <Input value={baseTinybars} onValueChange={setBaseTinybars} placeholder="50000000" autoCorrect="off" autoCapitalize="none" spellCheck={false} disabled={busy} /></Field>
    <Button data-variant="solid" disabled={busy || !address} onClick={() => void update()}>Publish updated records on Sepolia</Button>
    {message && <p role="status">{message}</p>}
    {txs.map(hash => <a key={hash} href={`https://sepolia.etherscan.io/tx/${hash}`} target="_blank" rel="noreferrer">Record write confirmed ↗</a>)}
  </section>;
}
