// One-time parent-name provisioning signed entirely in the operator's browser wallet —
// the private key never leaves MetaMask. Mirrors scripts/ens-setup.ts: deploy a
// PermissionedResolver + UserRegistry through the VerifiableFactory, point the parent
// at the fleet subregistry, then hand the verified configuration to the registry server,
// which re-checks every fact onchain before accepting it.
import { useEffect, useState } from 'react';
import { useAccount, usePublicClient, useWalletClient } from 'wagmi';
import { ConnectButton } from '@rainbow-me/rainbowkit';
import { encodeFunctionData, keccak256, stringToBytes, parseEventLogs, toHex, zeroAddress, type Address, type Hash } from 'viem';
import { parseAbi } from 'viem';
import { Button } from '@ui-sdk/react/button';
import { Field, FieldLabel } from '@ui-sdk/react/field';
import { Input } from '@ui-sdk/react/input';
import { api } from './api.js';
import { ActivateClaims } from './ActivateClaims';
import { fleetRegistry } from './public-claims';
import { ALL_ROLES, ROLE_REGISTRAR, PERMISSIONED_RESOLVER_IMPL, VERIFIABLE_FACTORY, factoryAbi, resolverInitAbi } from './ensv2-write.js';

const ETH_REGISTRY = '0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4' as const;
const USER_REGISTRY_IMPL = '0x9bd8a88719068d09ecee662f36c0e3856708366a' as const;
const registryAbi = parseAbi([
  'function getState(uint256 anyId) view returns ((uint8 status, uint64 expiry, address latestOwner, uint256 tokenId, uint256 resource))',
  'function getSubregistry(string label) view returns (address)',
  'function setSubregistry(uint256 anyId, address registry)',
]);
const userRegistryInitAbi = parseAbi(['function initialize((address account, uint256 roleBitmap)[] grants)']);
const grantRolesAbi = parseAbi(['function grantRootRoles(uint256 roleBitmap, address account) returns (bool)']);

type Step = { label: string; hash?: Hash; done: boolean };

export function ParentSetup() {
  const { address, isConnected } = useAccount();
  const { data: walletClient } = useWalletClient();
  const publicClient = usePublicClient();
  const [label, setLabel] = useState('hirepro');
  const [steps, setSteps] = useState<Step[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [finished, setFinished] = useState('');
  const [configured, setConfigured] = useState<{ name: string; registry: Address } | null>(null);
  const [maker, setMaker] = useState('');
  const [grantState, setGrantState] = useState<{ busy: boolean; hash?: Hash; error?: string; done?: boolean }>({ busy: false });

  useEffect(() => {
    const load = () => void api<{ name: string | null; registry?: Address }>('parent-config', undefined, 'GET')
      .then(c => { if (c.name && c.registry) setConfigured({ name: c.name, registry: c.registry }); })
      .catch(() => undefined);
    load();
    window.addEventListener('hirepros:parent-configured', load);
    return () => window.removeEventListener('hirepros:parent-configured', load);
  }, []);

  async function grant() {
    if (!walletClient || !publicClient || !configured) return;
    setGrantState({ busy: true });
    try {
      if (!/^0x[0-9a-fA-F]{40}$/.test(maker)) throw Error('Enter a valid 0x maker wallet address.');
      const hash = await walletClient.writeContract({ address: configured.registry, abi: grantRolesAbi,
        functionName: 'grantRootRoles', args: [ROLE_REGISTRAR, maker as Address] });
      setGrantState({ busy: true, hash });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== 'success') throw Error('grantRootRoles reverted onchain.');
      setGrantState({ busy: false, hash, done: true });
    } catch (e) {
      setGrantState({ busy: false, error: e instanceof Error ? e.message.slice(0, 250) : String(e) });
    }
  }

  const patch = (i: number, p: Partial<Step>) => setSteps(s => s.map((x, j) => (j === i ? { ...x, ...p } : x)));

  async function run() {
    if (!walletClient || !publicClient || !address) return;
    setError(''); setFinished('');
    const clean = label.trim().toLowerCase();
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(clean)) { setError('Enter a valid lowercase ENS label.'); return; }
    setBusy(true);
    setSteps([
      { label: 'Verify ownership onchain', done: false },
      { label: 'Deploy PermissionedResolver', done: false },
      { label: 'Deploy UserRegistry subregistry', done: false },
      { label: 'Point parent at subregistry', done: false },
      { label: 'Hand config to registry server', done: false },
    ]);
    try {
      const labelId = BigInt(keccak256(stringToBytes(clean)));
      const state = await publicClient.readContract({ address: ETH_REGISTRY, abi: registryAbi, functionName: 'getState', args: [labelId] });
      if (state.status !== 2) throw Error(`${clean}.eth is not registered on ENSv2 Sepolia (state ${state.status}).`);
      if (state.latestOwner.toLowerCase() !== address.toLowerCase()) {
        throw Error(`${clean}.eth is owned by ${state.latestOwner} — connect that wallet instead.`);
      }
      const existing = await publicClient.readContract({ address: ETH_REGISTRY, abi: registryAbi, functionName: 'getSubregistry', args: [clean] });
      patch(0, { done: true });

      let registryAddress: Address;
      let deployBlock = 0n;
      if (existing !== zeroAddress) {
        registryAddress = existing;
        patch(1, { done: true }); patch(2, { done: true }); patch(3, { done: true });
      } else {
        const deploy = async (impl: Address, initAbi: typeof resolverInitAbi | typeof userRegistryInitAbi, initArgs: readonly unknown[], step: number) => {
          const salt = BigInt(keccak256(toHex(crypto.getRandomValues(new Uint8Array(32)))));
          const data = encodeFunctionData({ abi: initAbi, functionName: 'initialize', args: initArgs as never });
          const hash = await walletClient.writeContract({ address: VERIFIABLE_FACTORY, abi: factoryAbi, functionName: 'deployProxy', args: [impl, salt, data] });
          patch(step, { hash });
          const receipt = await publicClient.waitForTransactionReceipt({ hash });
          if (receipt.status !== 'success') throw Error('deployProxy reverted onchain');
          const [log] = parseEventLogs({ abi: factoryAbi, eventName: 'ProxyDeployed', logs: receipt.logs });
          patch(step, { done: true });
          return { proxy: log.args.proxyAddress as Address, block: receipt.blockNumber };
        };
        await deploy(PERMISSIONED_RESOLVER_IMPL, resolverInitAbi, [[{ account: address, roleBitmap: ALL_ROLES }], []], 1);
        const reg = await deploy(USER_REGISTRY_IMPL, userRegistryInitAbi, [[{ account: address, roleBitmap: ALL_ROLES }]], 2);
        registryAddress = reg.proxy;
        deployBlock = reg.block;
        const hash = await walletClient.writeContract({ address: ETH_REGISTRY, abi: registryAbi, functionName: 'setSubregistry', args: [state.tokenId, registryAddress] });
        patch(3, { hash });
        const receipt = await publicClient.waitForTransactionReceipt({ hash });
        if (receipt.status !== 'success') throw Error('setSubregistry reverted onchain');
        patch(3, { done: true });
      }

      await api('parent-config', {
        label: clean, registry: registryAddress, registryDeployBlock: deployBlock.toString(),
        tokenId: state.tokenId.toString(), owner: address,
      });
      patch(4, { done: true });
      window.dispatchEvent(new Event('hirepros:parent-configured'));
      setFinished(`${clean}.eth is ready — mint agent subnames below.`);
    } catch (e) {
      setError(e instanceof Error ? e.message.slice(0, 300) : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel-box mint-flow">
      <div className="panel-head"><h2 className="panel-heading">Parent Name Setup</h2></div>
      <p className="muted-note">One-time onchain provisioning, signed in your wallet — no private keys anywhere. Connect the wallet that owns your <code>.eth</code> parent on Sepolia ENSv2.</p>
      <ConnectButton />
      {configured && (
        <div className="stack" style={{ marginTop: 12 }}>
          <p className="ok-note">Fleet live: <strong>{configured.name}</strong> — subregistry <code>{configured.registry.slice(0, 10)}…{configured.registry.slice(-6)}</code>{' '}
            <a href={`https://sepolia.etherscan.io/address/${configured.registry}`} target="_blank" rel="noreferrer">etherscan ↗</a></p>
          {isConnected && (
            <>
              {configured.name === 'hirepro.eth' && configured.registry.toLowerCase() === fleetRegistry.toLowerCase() && <ActivateClaims />}
              <details><summary>Advanced: delegate direct registrar authority</summary>
              <Field name="grant-maker">
                <FieldLabel>Grant a maker minting access</FieldLabel>
                <Input value={maker} onChange={e => setMaker(e.target.value)} placeholder="0x maker wallet address"
                  autoCorrect="off" autoCapitalize="none" spellCheck={false} disabled={grantState.busy} />
              </Field>
              <p className="muted-note">Only for trusted operators. A direct registrar grant can bypass public claim rules. Ordinary makers do not need this grant.</p>
              <Button type="button" onClick={() => void grant()} disabled={grantState.busy || !maker}>
                {grantState.busy ? 'Waiting for signature…' : 'Grant maker access'}
              </Button>
              {grantState.hash && (
                <p className="muted-note">tx: <a href={`https://sepolia.etherscan.io/tx/${grantState.hash}`} target="_blank" rel="noreferrer">etherscan ↗</a>{grantState.done ? ' — granted ✓' : ''}</p>
              )}
              {grantState.error && <p className="error-note">{grantState.error}</p>}
              </details>
            </>
          )}
        </div>
      )}
      {isConnected && !configured && (
        <div className="stack" style={{ marginTop: 12 }}>
          <Field name="parent-label">
            <FieldLabel>Parent label (.eth)</FieldLabel>
            <Input value={label} onChange={e => setLabel(e.target.value)} placeholder="hirepro" disabled={busy} />
          </Field>
          <Button onClick={run} disabled={busy}>{busy ? 'Waiting for signatures…' : 'Provision fleet subregistry'}</Button>
          {steps.length > 0 && (
            <ul className="step-list">
              {steps.map((s, i) => (
                <li key={i} data-done={s.done}>
                  {s.done ? '✓' : '○'} {s.label}
                  {s.hash && <> — <a href={`https://sepolia.etherscan.io/tx/${s.hash}`} target="_blank" rel="noreferrer">etherscan ↗</a></>}
                </li>
              ))}
            </ul>
          )}
          {error && <p className="error-note">{error}</p>}
          {finished && <p className="ok-note">{finished}</p>}
        </div>
      )}
    </section>
  );
}
