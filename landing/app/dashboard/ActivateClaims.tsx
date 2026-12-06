import { useState } from 'react';
import { useAccount, usePublicClient, useReadContract, useWalletClient } from 'wagmi';
import { concatHex, keccak256, parseAbi, zeroAddress } from 'viem';
import { Button } from '@ui-sdk/react/button';
import { claimer, claimState, deployer, deployerHash, fleetRegistry, salt } from './public-claims';
import { initCode } from './claimer-artifact';
import { ROLE_REGISTRAR, userRegistryAbi } from './ensv2-write';

const grantAbi = parseAbi(['function grantRootRoles(uint256 roleBitmap, address account) returns (bool)']);
export function ActivateClaims() {
  const { address, chainId } = useAccount();
  const client = usePublicClient({ chainId: 11155111 });
  const { data: wallet } = useWalletClient();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const admin = useReadContract({ chainId: 11155111, address: fleetRegistry, abi: userRegistryAbi,
    functionName: 'hasRootRoles', args: [ROLE_REGISTRAR << 128n, address ?? zeroAddress],
    query: { enabled: !!address && chainId === 11155111 } });
  if (!admin.data || chainId !== 11155111) return null;

  async function activate() {
    if (!client || !wallet || busy || await wallet.getChainId() !== 11155111) return;
    setBusy(true);
    try {
      let state = await claimState(client);
      if (state === 'undeployed') {
        const code = await client.getCode({ address: deployer });
        if (!code || keccak256(code) !== deployerHash) throw Error('Unexpected deterministic deployer.');
        setMessage('Approve deployment of the fixed registrar bytecode.');
        const hash = await wallet.sendTransaction({ to: deployer, data: concatHex([salt, initCode]) });
        if ((await client.waitForTransactionReceipt({ hash })).status !== 'success') throw Error('Deployment reverted.');
        state = await claimState(client);
      }
      if (state === 'ungranted') {
        setMessage('Approve granting only ROLE_REGISTRAR to the verified claimer contract.');
        const { request } = await client.simulateContract({ account: wallet.account, address: fleetRegistry,
          abi: grantAbi, functionName: 'grantRootRoles', args: [ROLE_REGISTRAR, claimer] });
        const hash = await wallet.writeContract(request);
        if ((await client.waitForTransactionReceipt({ hash })).status !== 'success') throw Error('Grant reverted.');
      }
      if (await claimState(client) !== 'active') throw Error('Activation not yet confirmed. Recheck before retrying.');
      setMessage('Public registration is active. Makers no longer need a personal grant.');
      window.dispatchEvent(new Event('hirepros:parent-configured'));
    } catch (e) { setMessage(e instanceof Error ? e.message.slice(0, 300) : 'Activation failed.'); }
    finally { setBusy(false); }
  }
  return <section className="stack"><h3>Open public agent registration</h3>
    <p>Deploy the HirePros registrar on Sepolia and grant it minting access. Anyone can then claim up to three available names per wallet. No access is granted to visitor wallets.</p>
    <code style={{ overflowWrap: 'anywhere' }}>{claimer}</code>
    <Button disabled={busy} onClick={() => void activate()}>Activate public registration</Button>
    {message && <p role="status">{message}</p>}</section>;
}
