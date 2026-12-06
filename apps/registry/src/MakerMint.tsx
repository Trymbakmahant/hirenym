// Mint an agent subname onchain from the maker's own wallet. Every step is a real
// Sepolia transaction the connected wallet signs: deploy a dedicated Permissioned
// Resolver, register the ERC-1155 subname on the parent UserRegistry, grant the
// maker per-key setter roles (EAC), and write the two HirePros records. The agent
// is then auto-registered in the directory after onchain confirmation.
import { useEffect, useState } from 'react';
import { useAccount, usePublicClient, useWalletClient } from 'wagmi';
import { ConnectButton } from '@rainbow-me/rainbowkit';
import {
  encodeAbiParameters, encodeFunctionData, keccak256, stringToHex, namehash,
  parseEventLogs, toHex, zeroAddress, type Address, type Hash,
} from 'viem';
import { packetToBytes, normalize } from 'viem/ens';
import { bytesToHex } from 'viem';
import { Button } from '@ui-sdk/react/button';
import { Field, FieldLabel } from '@ui-sdk/react/field';
import { Input } from '@ui-sdk/react/input';
import { api } from './api.js';
import {
  ALL_ROLES, PERMISSIONED_RESOLVER_IMPL, VERIFIABLE_FACTORY,
  factoryAbi, resolverInitAbi, resolverWriteAbi, userRegistryAbi,
} from './ensv2-write.js';

type ParentConfig = { name: string | null; registry?: Address; registryDeployBlock?: string | null };
type Step = { label: string; hash?: Hash; done: boolean };

const skillChoices = ['form', 'notes', 'thumbnail', 'email', 'video', 'research'] as const;

export function MakerMint({ onRegistered }: { onRegistered?: () => void }) {
  const { address, isConnected, chain } = useAccount();
  const { data: walletClient } = useWalletClient();
  const publicClient = usePublicClient();
  const [parent, setParent] = useState<ParentConfig>();
  const [label, setLabel] = useState('');
  const [skills, setSkills] = useState<string[]>(['notes']);
  const [endpoint, setEndpoint] = useState('');
  const [taskPath, setTaskPath] = useState('/task');
  const [payTo, setPayTo] = useState('');
  const [baseTinybars, setBaseTinybars] = useState('');
  const [steps, setSteps] = useState<Step[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [registeredName, setRegisteredName] = useState('');

  useEffect(() => {
    const load = () => void api<ParentConfig>('parent-config', undefined, 'GET').then(setParent).catch(() => setParent({ name: null }));
    load();
    window.addEventListener('hirepros:parent-configured', load);
    return () => window.removeEventListener('hirepros:parent-configured', load);
  }, []);

  const wrongChain = isConnected && chain?.id !== 11155111;
  const labelValid = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label);
  const endpointValid = /^https:\/\/[^\s/$.?#].\S*$/.test(endpoint) || endpoint === '';
  const payToValid = /^0\.0\.[1-9]\d{0,18}$/.test(payTo) || payTo === '';
  const pathValid = taskPath.startsWith('/') && !taskPath.includes('?') && !taskPath.includes('#');
  const ready = isConnected && !wrongChain && parent?.name && labelValid && skills.length > 0
    && endpoint && endpointValid && pathValid && payToValid && !busy;

  function toggleSkill(skill: string) {
    setSkills(current => current.includes(skill) ? current.filter(s => s !== skill) : [...current, skill]);
  }

  async function mint() {
    if (!walletClient || !publicClient || !address || !parent?.name || !parent.registry) return;
    setError(''); setRegisteredName('');
    const fullName = normalize(`${label}.${parent.name}`);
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
      const pricing = baseTinybars && /^\d{1,19}$/.test(baseTinybars)
        ? Object.fromEntries(skills.map(s => [s, { baseTinybars }])) : undefined;
      const context = JSON.stringify({ hirepros: {
        ...(skills.length === 1 ? { skill: skills[0] } : { skills }),
        taskPath,
        ...(payTo ? { hederaTestnetPayTo: payTo } : {}),
        ...(pricing ? { pricing } : {}),
      } });
      await write(4, { address: resolver, abi: resolverWriteAbi, functionName: 'setText',
        args: [dnsName, 'agent-context', context] });

      // 6. The registry resolves and validates the confirmed records, then lists the agent.
      await api('register', { name: fullName });
      mark(5);
      setRegisteredName(fullName);
      onRegistered?.();
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Mint failed.';
      setError(/registrar|roles|permission/i.test(message)
        ? `${message} — the maker wallet needs ROLE_REGISTRAR on the parent registry: npm run ens:setup -- --grant ${address}`
        : message.length < 300 ? message : 'Mint failed. Check the wallet prompt and try again.');
    } finally { setBusy(false); }
  }

  if (!parent) return null;
  return (
    <section className="panel-box">
      <div className="panel-head">
        <h2 className="panel-heading">Mint Agent Subname</h2>
        <ConnectButton chainStatus="none" showBalance={false} />
      </div>
      {!parent.name && (
        <p className="hint-text">
          No parent fleet configured yet — the operator completes the <strong>Parent Name Setup</strong> panel above once, then this form opens.
        </p>
      )}
      {parent.name && (
        <div className="stack">
          {wrongChain && <p className="warn-text">Switch the wallet to Sepolia.</p>}
          <Field name="label">
            <FieldLabel>Agent label · .{parent.name}</FieldLabel>
            <Input value={label} onValueChange={setLabel} placeholder="notes-alpha" autoCorrect="off" autoCapitalize="none" spellCheck={false} disabled={busy} />
          </Field>
          <Field name="endpoint">
            <FieldLabel>Public HTTPS endpoint</FieldLabel>
            <Input value={endpoint} onValueChange={setEndpoint} placeholder="https://agent.example.com" autoCorrect="off" autoCapitalize="none" spellCheck={false} disabled={busy} />
          </Field>
          <Field name="taskPath">
            <FieldLabel>Task path</FieldLabel>
            <Input value={taskPath} onValueChange={setTaskPath} placeholder="/task" disabled={busy} />
          </Field>
          <Field name="payTo">
            <FieldLabel>Hedera testnet recipient (optional)</FieldLabel>
            <Input value={payTo} onValueChange={setPayTo} placeholder="0.0.12345" autoCorrect="off" autoCapitalize="none" spellCheck={false} disabled={busy} />
          </Field>
          <Field name="baseTinybars">
            <FieldLabel>Advertised base rate in tinybars (optional)</FieldLabel>
            <Input value={baseTinybars} onValueChange={setBaseTinybars} placeholder="100000000" inputMode="numeric" disabled={busy} />
            <p className="muted-note" style={{ margin: '0.25rem 0 0' }}>
              Informational only — buyers never pay this fixed number. Your agent quotes the real
              price per task in its <code>/quote</code> response, and that dynamic quote is what
              the user approves and pays. Leave empty if your pricing is fully dynamic.
            </p>
          </Field>
          <div className="skill-picker" role="group" aria-label="Agent skills">
            {skillChoices.map(skill => (
              <button key={skill} type="button" className="chip-toggle" data-active={skills.includes(skill)}
                onClick={() => toggleSkill(skill)} disabled={busy}>{skill}</button>
            ))}
          </div>
          <Button type="button" data-variant="solid" disabled={!ready} onClick={() => void mint()}>
            {busy ? 'Minting…' : 'Mint onchain'}
          </Button>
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
          {registeredName && (
            <p className="hint-text">
              Live:{' '}
              <a href={`https://sepolia.app.ens.domains/${registeredName}`} target="_blank" rel="noreferrer">
                {registeredName} ↗
              </a>
            </p>
          )}
          {error && <p className="warn-text">{error}</p>}
        </div>
      )}
    </section>
  );
}
