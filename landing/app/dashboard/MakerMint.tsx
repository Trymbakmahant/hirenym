// Mint an agent subname onchain from the maker's own wallet. Every step is a real
// Sepolia transaction the connected wallet signs: deploy a dedicated Permissioned
// Resolver, register the ERC-1155 subname on the parent UserRegistry, grant the
// maker per-key setter roles (EAC), and write the two HirePros records. The agent
// is then auto-registered in the directory after onchain confirmation.
import { useEffect, useState } from 'react';
import { useAccount, usePublicClient, useReadContract, useWalletClient } from 'wagmi';
import { ConnectButton } from '@rainbow-me/rainbowkit';
import { useQuery } from '@tanstack/react-query';
import {
  encodeAbiParameters, encodeFunctionData, keccak256, stringToHex, namehash,
  parseEventLogs, toHex, zeroAddress, type Address, type Hash,
} from 'viem';
import { packetToBytes, normalize } from 'viem/ens';
import { bytesToHex } from 'viem';
import { Button } from '@ui-sdk/react/button';
import { Field, FieldError, FieldLabel } from '@ui-sdk/react/field';
import { Input } from '@ui-sdk/react/input';
import { api } from './api.js';
import { claimer, claimAbi, claimState, fleetRegistry } from './public-claims';
import {
  ALL_ROLES, ROLE_REGISTRAR, PERMISSIONED_RESOLVER_IMPL, VERIFIABLE_FACTORY,
  factoryAbi, resolverInitAbi, resolverWriteAbi, userRegistryAbi,
} from './ensv2-write.js';

type ParentConfig = { name: string | null; registry?: Address; registryDeployBlock?: string | null };
type Step = { label: string; hash?: Hash; done: boolean };

const skillChoices = ['form', 'notes', 'thumbnail', 'email', 'video', 'research'] as const;
type RegistrationField = 'label' | 'endpoint' | 'taskPath' | 'payTo' | 'baseTinybars';

function endpointError(endpoint: string): string {
  if (!endpoint) return 'Enter your agent’s public HTTPS address.';
  if (/\s/.test(endpoint)) return 'Remove spaces inside the address, for example https://agent.example.com.';
  if (!endpoint.startsWith('https://')) return 'Start the address with https://, for example https://agent.example.com.';
  if (new TextEncoder().encode(endpoint).length > 2048) return 'Keep the address within 2,048 bytes.';
  try {
    const url = new URL(endpoint);
    if (!url.hostname || endpoint.includes('\\')) return 'Enter a valid HTTPS address, for example https://agent.example.com.';
    if (url.username || url.password) return 'Remove the username or password from the address.';
    if (url.port && url.port !== '443') return 'Use the default HTTPS port (443).';
    if (url.hostname === 'localhost' || url.hostname.endsWith('.localhost') || url.hostname.endsWith('.local')
      || url.hostname === '[::1]' || url.hostname === '0.0.0.0' || url.hostname.startsWith('127.')) {
      return 'Use a public HTTPS address instead of a local development address.';
    }
  } catch {
    return 'Enter a valid HTTPS address, for example https://agent.example.com.';
  }
  return '';
}

function taskPathError(taskPath: string): string {
  if (!taskPath) return 'Enter the task path, for example /task.';
  if (!taskPath.startsWith('/') || taskPath.startsWith('//') || /[\\\s?#]/.test(taskPath)) {
    return 'Use a path such as /task, starting with one slash and without spaces, backslashes, ? or #.';
  }
  return '';
}

export function MakerMint({ onRegistered, onUseExisting }: { onRegistered: (name: string) => void; onUseExisting: () => void }) {
  const { address, isConnected, chain } = useAccount();
  const { data: walletClient } = useWalletClient();
  const publicClient = usePublicClient();
  const [parent, setParent] = useState<ParentConfig>();
  const [labelInput, setLabel] = useState('');
  const label = labelInput.trim();
  const [skills, setSkills] = useState<string[]>(['notes']);
  const [endpointInput, setEndpoint] = useState('');
  const endpoint = endpointInput.trim();
  const [taskPathInput, setTaskPath] = useState('/task');
  const taskPath = taskPathInput.trim();
  const [payToInput, setPayTo] = useState('');
  const payTo = payToInput.trim();
  const [baseTinybarsInput, setBaseTinybars] = useState('');
  const baseTinybars = baseTinybarsInput.trim();
  const [touched, setTouched] = useState<Partial<Record<RegistrationField, boolean>>>({});
  const [trimmed, setTrimmed] = useState<Partial<Record<RegistrationField, boolean>>>({});
  const [steps, setSteps] = useState<Step[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [claimedName, setClaimedName] = useState('');
  const isPublicFleet = parent?.name === 'hirepro.eth' && parent.registry?.toLowerCase() === fleetRegistry.toLowerCase();
  const publicAccess = useQuery({ queryKey: ['public-registrar', claimer, publicClient?.chain.id],
    queryFn: () => claimState(publicClient!), enabled: !!(isPublicFleet && publicClient), retry: 1 });

  useEffect(() => {
    const load = () => void api<ParentConfig>('parent-config', undefined, 'GET').then(setParent).catch(() => setParent({ name: null }));
    load();
    window.addEventListener('hirepros:parent-configured', load);
    return () => window.removeEventListener('hirepros:parent-configured', load);
  }, []);

  const wrongChain = isConnected && chain?.id !== 11155111;
  const access = useReadContract({
    chainId: 11155111, address: parent?.registry, abi: userRegistryAbi,
    functionName: 'hasRootRoles', args: [ROLE_REGISTRAR, address ?? zeroAddress],
    query: { enabled: !!(!isPublicFleet && address && parent?.registry && !wrongChain), retry: 1 },
  });
  const authorized = isConnected && !wrongChain && (isPublicFleet
    ? publicAccess.data === 'active' && !publicAccess.isError : !access.isError && access.data === true);
  const labelValid = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label) && label.slice(2, 4) !== '--' &&
    (!isPublicFleet || (label.length >= 3 && !['www','admin','root','hirepro','support','ens','hedera'].includes(label)));
  const errors: Record<RegistrationField, string> = {
    label: !label ? 'Enter an agent name, for example notes-alpha.' : !labelValid
      ? `Use an unreserved lowercase name with letters, digits or interior hyphens (${isPublicFleet ? '3' : '1'}–63 characters). Hyphens cannot occupy both the third and fourth positions.` : '',
    endpoint: endpointError(endpoint),
    taskPath: taskPathError(taskPath),
    payTo: payTo && !/^0\.0\.[1-9]\d{0,18}$/.test(payTo) ? 'Enter a Hedera account such as 0.0.12345, or leave this blank for free tasks.' : '',
    baseTinybars: baseTinybars && !/^\d{1,19}$/.test(baseTinybars) ? 'Enter a whole number of tinybars (up to 19 digits), without decimals or commas, or leave this blank.' : '',
  };
  const values = { label: labelInput, endpoint: endpointInput, taskPath: taskPathInput, payTo: payToInput, baseTinybars: baseTinybarsInput };
  const visibleError = (field: RegistrationField) => (touched[field] || values[field].length > 0) ? errors[field] : '';
  const ready = authorized && parent?.name && !Object.values(errors).some(Boolean) && skills.length > 0 && !busy;

  function changeField(field: RegistrationField, value: string, setter: (value: string) => void) {
    setter(value);
    setTrimmed(current => ({ ...current, [field]: false }));
  }

  function blurField(field: RegistrationField, setter: (value: string) => void) {
    const value = values[field];
    setter(value.trim());
    setTouched(current => ({ ...current, [field]: true }));
    if (value !== value.trim()) setTrimmed(current => ({ ...current, [field]: true }));
  }

  function feedback(field: RegistrationField) {
    return <>
      {visibleError(field) && <FieldError className="warn-text">{visibleError(field)}</FieldError>}
      {(trimmed[field] || values[field] !== values[field].trim()) && <span className="hint-text" role="status">
        {trimmed[field] ? 'Removed extra spaces at the start or end.' : 'Extra spaces at the start or end will be removed automatically.'}
      </span>}
    </>;
  }

  function toggleSkill(skill: string) {
    setSkills(current => current.includes(skill) ? current.filter(s => s !== skill) : [...current, skill]);
  }

  async function mint() {
    if (!ready || !walletClient || !publicClient || !address || !parent?.name || !parent.registry) return;
    setError('');
    let fullName: string;
    try { fullName = normalize(`${label}.${parent.name}`); } catch { setError('Choose a valid ENS name.'); return; }
    const pricing = baseTinybars && /^\d{1,19}$/.test(baseTinybars)
      ? Object.fromEntries(skills.map(s => [s, { baseTinybars }])) : undefined;
    const context = JSON.stringify({ hirepros: {
      ...(skills.length === 1 ? { skill: skills[0] } : { skills }), taskPath,
      ...(payTo ? { hederaTestnetPayTo: payTo } : {}), ...(pricing ? { pricing } : {}),
    } });
    setClaimedName('');
    if (isPublicFleet) {
      setBusy(true);
      setSteps([]);
      let mined = false;
      try {
        if (await claimState(publicClient) !== 'active') throw Error('Public registration is not active.');
        const { request } = await publicClient.simulateContract({ account: address, address: claimer,
          abi: claimAbi, functionName: 'claim', args: [label, endpoint, context] });
        const hash = await walletClient.writeContract(request);
        setSteps([{ label: `Claim ${fullName} and publish agent records`, hash, done: false }]);
        if ((await publicClient.waitForTransactionReceipt({ hash })).status !== 'success') throw Error('Claim reverted. The name was not registered.');
        mined = true;
        setSteps([{ label: 'Name claimed and records published', hash, done: true }]);
        setClaimedName(fullName);
        await api('register', { name: fullName });
        onRegistered(fullName);
      } catch (e) {
        setError(mined ? `Directory listing failed: ${e instanceof Error ? e.message.slice(0, 240) : 'Registry unavailable.'}`
          : e instanceof Error ? e.message.slice(0, 350) : 'Claim failed.');
      } finally { setBusy(false); }
      return;
    }
    const plan: Step[] = [
      { label: 'Deploy dedicated PermissionedResolver', done: false },
      { label: `Register ${fullName} (ERC-1155)`, done: false },
      { label: 'Grant per-key setter roles (EAC)', done: false },
      { label: 'Write agent-endpoint[web] record', done: false },
      { label: 'Write agent-context record', done: false },
      { label: 'Auto-register in HirePros directory', done: false },
    ];
    setSteps(plan.map(s => ({ ...s })));
    setBusy(true);
    const mark = (index: number, hash?: Hash) => setSteps(current => current.map((s, i) => i === index ? { ...s, done: true, hash: hash ?? s.hash } : s));
    const write = async (index: number, args: Parameters<NonNullable<typeof walletClient>['writeContract']>[0]): Promise<Hash> => {
      const hash = await walletClient.writeContract(args);
      setSteps(current => current.map((s, i) => i === index ? { ...s, hash } : s));
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== 'success') throw Error(`${plan[index].label} reverted onchain.`);
      mark(index, hash);
      return hash;
    };
    try {
      const permission = await access.refetch();
      if (permission.isError) throw Error('Could not verify minting access. No transaction was submitted.');
      if (!permission.data) throw Error(`This wallet no longer has minting access on ${parent.name}.`);
      // 1. A dedicated resolver per agent: EAC grants on it can never leak across agents.
      const version = BigInt(Date.now());
      const salt = BigInt(keccak256(encodeAbiParameters(
        [{ type: 'bytes32' }, { type: 'address' }, { type: 'uint256' }],
        [keccak256(stringToHex('AgentResolver')), address, version])));
      const initData = encodeFunctionData({ abi: resolverInitAbi, functionName: 'initialize',
        args: [[{ account: address, roleBitmap: ALL_ROLES }], []] });
      const deployHash = await walletClient.writeContract({
        address: VERIFIABLE_FACTORY, abi: factoryAbi, functionName: 'deployProxy',
        args: [PERMISSIONED_RESOLVER_IMPL, salt, initData],
      });
      setSteps(current => current.map((s, i) => i === 0 ? { ...s, hash: deployHash } : s));
      const deployReceipt = await publicClient.waitForTransactionReceipt({ hash: deployHash });
      if (deployReceipt.status !== 'success') throw Error('Resolver deployment reverted onchain.');
      const [log] = parseEventLogs({ abi: factoryAbi, eventName: 'ProxyDeployed', logs: deployReceipt.logs });
      const resolver = log.args.proxyAddress as Address;
      mark(0, deployHash);

      // 2. Mint the subname to the maker's wallet. Requires ROLE_REGISTRAR, granted once
      //    by the parent operator with `npm run ens:setup -- --grant <maker>`.
      const farExpiry = BigInt(Math.floor(Date.now() / 1000) + 10 * 365 * 24 * 60 * 60);
      await write(1, { address: parent.registry, abi: userRegistryAbi, functionName: 'register',
        args: [label, address, zeroAddress, resolver, ALL_ROLES, farExpiry] });

      // 3. Per-key EAC grants: only these exact record keys may be written by the maker,
      //    scoped by the setter calldata — Enhanced Access Control in action.
      const dnsName = bytesToHex(packetToBytes(fullName));
      for (const key of ['agent-endpoint[web]', 'agent-context']) {
        const setter = encodeFunctionData({ abi: resolverWriteAbi, functionName: 'setText', args: ['0x', key, ''] });
        await write(2, { address: resolver, abi: resolverWriteAbi, functionName: 'grantSetterRoles', args: [setter, address] });
      }

      // 4+5. The two HirePros records, written by the maker's own wallet.
      await write(3, { address: resolver, abi: resolverWriteAbi, functionName: 'setText',
        args: [dnsName, 'agent-endpoint[web]', endpoint] });
      await write(4, { address: resolver, abi: resolverWriteAbi, functionName: 'setText',
        args: [dnsName, 'agent-context', context] });

      // 6. The registry resolves and validates the confirmed records, then lists the agent.
      setClaimedName(fullName);
      await api('register', { name: fullName });
      mark(5);
      onRegistered(fullName);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Mint failed.';
      setError(/registrar|roles|permission/i.test(message)
        ? `Ask the fleet operator to grant ${address} permission to register names, then try again.`
        : message.length < 300 ? message : 'Mint failed. Check the wallet prompt and try again.');
    } finally { setBusy(false); }
  }

  if (claimedName) return <section className="panel-box stack" aria-live="polite">
    <h2 className="panel-heading">Name confirmed on Sepolia</h2>
    <strong>{claimedName}</strong>
    <p>{busy ? 'Listing the agent in HirePros…' : 'Only the directory listing remains. No wallet signature or additional gas is needed.'}</p>
    {error && <p role="alert">{error}</p>}
    {!busy && <Button onClick={async () => {
      setBusy(true); setError('');
      try { await api('register', { name: claimedName }); onRegistered(claimedName); }
      catch (e) { setError(e instanceof Error ? e.message : 'Listing failed. Please retry.'); }
      finally { setBusy(false); }
    }}>Retry directory listing</Button>}
  </section>;
  return (
    <section className="panel-box">
      <div className="panel-head">
        <h2 className="panel-heading">Register a new agent</h2>
        <ConnectButton chainStatus="none" showBalance={false} />
      </div>
      {!parent && <p role="status">Loading fleet settings…</p>}
      {parent && !parent.name && (
        <p className="hint-text">
          No fleet is configured yet. Use an existing ENS name, or ask the operator to complete setup under Agent status → Advanced.
        </p>
      )}
      {parent?.name && (
        <div className="stack">
          <p className="hint-text">{isPublicFleet ? 'Bring a public HTTPS agent endpoint and a wallet with Sepolia gas. Public claims last one year, up to three per wallet. No personal operator grant is needed.' : `Bring a public HTTPS endpoint and a Sepolia wallet authorized by the ${parent.name} operator.`}</p>
          {wrongChain && <p className="warn-text">Switch the wallet to Sepolia.</p>}
          {isConnected && !wrongChain && !authorized && <div className="panel-box" role="status">
            <p>{isPublicFleet ? publicAccess.isError ? 'Could not verify public registration on Sepolia.'
              : publicAccess.isPending ? 'Checking public registration…' : 'Public claims are awaiting activation by the fleet operator. Existing agent listings remain open.'
              : access.isError ? 'We couldn’t check your minting access on Sepolia.' : access.data === false
              ? `This wallet doesn’t have minting access on ${parent.name} yet. Only names under this fleet need a grant.`
              : 'Checking this wallet’s minting access on Sepolia…'}</p>
            <Button type="button" onClick={onUseExisting}>List an existing .eth agent without approval →</Button>{' '}
            <Button type="button" disabled={access.isFetching || publicAccess.isFetching} onClick={() => { if (isPublicFleet) void publicAccess.refetch(); else void access.refetch(); }}>Recheck access</Button>
          </div>}
          {(authorized || busy) && <>
          <Field name="label" invalid={!!visibleError('label')}>
            <FieldLabel>Agent name</FieldLabel>
            <Input value={labelInput} onValueChange={value => changeField('label', value, setLabel)} onBlur={() => blurField('label', setLabel)} placeholder="notes-alpha" autoCorrect="off" autoCapitalize="none" spellCheck={false} disabled={busy} />
            <span className="ens-preview">ENS name: <strong>{label || 'your-agent'}.{parent.name}</strong></span>
            {feedback('label')}
          </Field>
          <div className="form-split">
            <Field name="endpoint" invalid={!!visibleError('endpoint')}>
              <FieldLabel>Public HTTPS address</FieldLabel>
              <Input value={endpointInput} onValueChange={value => changeField('endpoint', value, setEndpoint)} onBlur={() => blurField('endpoint', setEndpoint)} placeholder="https://agent.example.com" autoCorrect="off" autoCapitalize="none" spellCheck={false} disabled={busy} />
              {feedback('endpoint')}
            </Field>
            <Field name="taskPath" invalid={!!visibleError('taskPath')}>
              <FieldLabel>Task path</FieldLabel>
              <Input value={taskPathInput} onValueChange={value => changeField('taskPath', value, setTaskPath)} onBlur={() => blurField('taskPath', setTaskPath)} placeholder="/task" disabled={busy} />
              {feedback('taskPath')}
            </Field>
          </div>
          <Field name="payTo" invalid={!!visibleError('payTo')}>
            <FieldLabel>Payout account · Hedera testnet (optional)</FieldLabel>
            <Input value={payToInput} onValueChange={value => changeField('payTo', value, setPayTo)} onBlur={() => blurField('payTo', setPayTo)} placeholder="0.0.12345" autoCorrect="off" autoCapitalize="none" spellCheck={false} disabled={busy} />
            {feedback('payTo')}
            <span className="hint-text">For paid tasks, enter the account that receives testnet HBAR and return a paid quote. Leave blank for free tasks.</span>
          </Field>
          <details className="soft-details"><summary>Optional: advertise a starting rate</summary>
          <Field name="baseTinybars" invalid={!!visibleError('baseTinybars')}>
            <FieldLabel>Advertised base rate in tinybars (optional)</FieldLabel>
            <Input value={baseTinybarsInput} onValueChange={value => changeField('baseTinybars', value, setBaseTinybars)} onBlur={() => blurField('baseTinybars', setBaseTinybars)} placeholder="100000000" inputMode="numeric" disabled={busy} />
            {feedback('baseTinybars')}
            <p className="hint-text" style={{ marginTop: '0.35rem' }}>
              Informational only — buyers pay the live dynamic quote returned by your endpoint.
            </p>
          </Field>
          </details>
          <div className="stack" style={{ gap: '0.45rem' }}>
            <span className="mono-label">WHAT CAN CLIENTS HIRE THIS AGENT TO DO?</span>
            <div className="skill-picker" role="group" aria-label="Agent skills" aria-describedby={!skills.length ? 'registration-skills-error' : undefined}>
              {skillChoices.map(skill => (
                <button key={skill} type="button" className="chip-toggle" data-active={skills.includes(skill)} aria-pressed={skills.includes(skill)}
                  onClick={() => toggleSkill(skill)} disabled={busy}>{skill}</button>
              ))}
            </div>
            {!skills.length && <span id="registration-skills-error" className="warn-text" role="status">Select at least one capability for your agent.</span>}
          </div>
          </>}
          {steps.length > 0 && (
            <ol className="mint-steps">
              {steps.map((step, i) => (
                <li key={i} data-done={step.done}>
                  <span>{step.done ? '✓' : '·'} {step.label}</span>
                  {step.hash && (
                    <a href={`https://sepolia.etherscan.io/tx/${step.hash}`} target="_blank" rel="noreferrer">tx ↗</a>
                  )}
                </li>
              ))}
            </ol>
          )}
          {error && <p className="warn-text">{error}</p>}
          <div className="form-actions">
            {(authorized || busy) && (
              <Button type="button" data-variant="solid" disabled={!ready} onClick={() => void mint()}>
                {busy ? 'Registering…' : 'Register on Sepolia'}
              </Button>
            )}
            {(!isConnected || wrongChain || authorized || !parent?.name) && (
              <Button type="button" disabled={busy} onClick={onUseExisting}>
                List existing .eth agent →
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
