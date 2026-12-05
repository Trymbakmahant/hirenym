// One-time ENSv2 parent setup for the HirePros agent fleet. Registers (or reuses) a
// parent .eth name on the official Sepolia ENSv2 deployment, deploys its UserRegistry
// subregistry + PermissionedResolver through the VerifiableFactory, and points the
// parent at them. Makers then mint agent subnames from the dashboard with their own
// wallets once the operator grants them ROLE_REGISTRAR with --grant.
//
// Usage:
//   node --env-file-if-exists=.env dist/scripts/ens-setup.js --name hirepros
//   node --env-file-if-exists=.env dist/scripts/ens-setup.js --grant 0xMakerAddress
// Requires SEPOLIA_PRIVATE_KEY (operator wallet with Sepolia ETH) and SEPOLIA_RPC_URL.
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import {
  createPublicClient, createWalletClient, http, parseAbi, encodeAbiParameters, encodeFunctionData,
  parseEventLogs, keccak256, toHex, stringToHex, stringToBytes, namehash, getAddress, formatEther, zeroAddress,
  type Address,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';

// Official ENSv2 Sepolia deployment — https://docs.ens.domains/learn/deployments/
const ETH_REGISTRY = getAddress('0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4');
const ETH_REGISTRAR = getAddress('0xf633e7fc17e2bbe0d0965d18ec1821dcb754a3d3');
const MOCK_USDC = getAddress('0x240b0316df57887dbbe58b586508b19e633a14aa');
const VERIFIABLE_FACTORY = getAddress('0xda70306c98e97ece36f997a21368e53298572991');
const PERMISSIONED_RESOLVER_IMPL = getAddress('0x115eb53f0c60696633855f90b138178fb40b2b2c');
const USER_REGISTRY_IMPL = getAddress('0x9bd8a88719068d09ecee662f36c0e3856708366a');

// EAC roles (RegistryRolesLib): bit 0 of every nybble = all roles+admins; registrar is bit 0.
const ALL_ROLES = BigInt('0x' + '1'.repeat(64));
const ROLE_REGISTRAR = 1n;

const registrarAbi = parseAbi([
  'function isAvailable(string label) view returns (bool)',
  'function MIN_COMMITMENT_AGE() view returns (uint64)',
  'function getRegisterPrice(string label, uint64 duration, address paymentToken) view returns (uint256 base, uint256 premium)',
  'function makeCommitment(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, bytes32 referrer) view returns (bytes32)',
  'function commit(bytes32 commitment)',
  'function register(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, address paymentToken, bytes32 referrer) returns (uint256 tokenId)',
]);
const erc20Abi = parseAbi(['function mint(address to, uint256 amount)', 'function approve(address spender, uint256 amount) returns (bool)']);
const registryAbi = parseAbi([
  'function getState(uint256 anyId) view returns ((uint8 status, uint64 expiry, address latestOwner, uint256 tokenId, uint256 resource))',
  'function setSubregistry(uint256 anyId, address registry)',
  'function grantRootRoles(uint256 roleBitmap, address account) returns (bool)',
]);
const factoryAbi = parseAbi([
  'function deployProxy(address implementation, uint256 salt, bytes data) returns (address proxy)',
  'event ProxyDeployed(address indexed sender, address indexed proxyAddress, uint256 salt, address implementation)',
]);
const resolverInitAbi = parseAbi(['function initialize((address account, uint256 roleBitmap)[] grants, bytes[] calls)']);
const userRegistryInitAbi = parseAbi(['function initialize((address account, uint256 roleBitmap)[] grants)']);

const configPath = '.data/ens-parent.json';
type ParentConfig = {
  name: string; registry: Address; resolver: Address; registryDeployBlock: string;
  tokenId: string; owner: Address; configuredAt: string;
};
export function loadParentConfig(): ParentConfig | undefined {
  try { return JSON.parse(readFileSync(configPath, 'utf8')); } catch { return undefined; }
}

async function main() {
  const args = process.argv.slice(2);
  const rpc = process.env.SEPOLIA_RPC_URL;
  const rawKey = process.env.SEPOLIA_PRIVATE_KEY;
  if (!rpc) throw Error('Set SEPOLIA_RPC_URL in .env.');
  if (!rawKey) throw Error('Set SEPOLIA_PRIVATE_KEY in .env (operator wallet, Sepolia ETH needed for gas).');
  const account = privateKeyToAccount((rawKey.startsWith('0x') ? rawKey : `0x${rawKey}`) as `0x${string}`);
  const client = createPublicClient({ chain: sepolia, transport: http(rpc) });
  const wallet = createWalletClient({ account, chain: sepolia, transport: http(rpc) });
  const write = async (label: string, args: Parameters<typeof wallet.writeContract>[0]) => {
    const hash = await wallet.writeContract(args);
    console.log(`   tx (${label}): ${hash}`);
    console.log(`   https://sepolia.etherscan.io/tx/${hash}`);
    const receipt = await client.waitForTransactionReceipt({ hash });
    if (receipt.status !== 'success') throw Error(`${label} reverted onchain`);
    return receipt;
  };
  const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

  console.log(`Operator: ${account.address}`);
  console.log(`Sepolia ETH: ${formatEther(await client.getBalance({ address: account.address }))}`);

  // --grant: give a maker wallet permission to mint subnames under the parent registry.
  const grantIndex = args.indexOf('--grant');
  if (grantIndex !== -1) {
    const maker = args[grantIndex + 1] as Address | undefined;
    const config = loadParentConfig();
    if (!config) throw Error('Run --name setup first; no parent registry configured.');
    if (!maker || !/^0x[0-9a-fA-F]{40}$/.test(maker)) throw Error('Pass a maker wallet address: --grant 0x...');
    console.log(`Granting ROLE_REGISTRAR on ${config.name}'s subregistry to ${maker}...`);
    await write('grantRootRoles', { address: config.registry, abi: registryAbi, functionName: 'grantRootRoles', args: [ROLE_REGISTRAR, getAddress(maker)] });
    console.log('Done. The maker can now mint agent subnames from the dashboard.');
    return;
  }

  const nameIndex = args.indexOf('--name');
  const label = nameIndex !== -1 ? args[nameIndex + 1] : undefined;
  if (!label || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) {
    throw Error('Pass a lowercase ENS label: --name hirepros (or use --grant 0x... for existing setups).');
  }
  const fullName = `${label}.eth`;

  const deployProxy = async (implementation: Address, initAbi: typeof resolverInitAbi | typeof userRegistryInitAbi,
    initArgs: readonly unknown[], saltSeed: string, tag: string) => {
    const version = BigInt(Date.now());
    const salt = BigInt(keccak256(encodeAbiParameters(
      [{ type: 'bytes32' }, { type: 'bytes32' }, { type: 'uint256' }],
      [keccak256(stringToHex(saltSeed)), namehash(fullName), version])));
    const initData = encodeFunctionData({ abi: initAbi, functionName: 'initialize', args: initArgs as never });
    const receipt = await write(`deploy ${tag} proxy`, {
      address: VERIFIABLE_FACTORY, abi: factoryAbi, functionName: 'deployProxy', args: [implementation, salt, initData] });
    const [log] = parseEventLogs({ abi: factoryAbi, eventName: 'ProxyDeployed', logs: receipt.logs });
    return { address: log.args.proxyAddress as Address, block: receipt.blockNumber };
  };

  const labelId = BigInt(keccak256(stringToBytes(label)));
  const existing = loadParentConfig();
  let tokenId: bigint, resolverAddress: Address, registryAddress: Address, deployBlock: bigint;

  const available = await client.readContract({ address: ETH_REGISTRAR, abi: registrarAbi, functionName: 'isAvailable', args: [label] });
  if (available) {
    console.log(`\n[1/4] ${fullName} is available. Minting MockUSDC and deploying the root resolver...`);
    await write('mint MockUSDC', { address: MOCK_USDC, abi: erc20Abi, functionName: 'mint', args: [account.address, 1_000_000_000n] });
    const resolver = await deployProxy(PERMISSIONED_RESOLVER_IMPL, resolverInitAbi,
      [[{ account: account.address, roleBitmap: ALL_ROLES }], []], 'OwnedResolver', 'resolver');
    resolverAddress = resolver.address;
    console.log(`   resolver: ${resolverAddress}`);

    console.log(`\n[2/4] Registering ${fullName} (commit, wait, register)...`);
    const duration = 31536000n;
    const secret = keccak256(toHex(crypto.randomUUID()));
    const referrer = `0x${'0'.repeat(64)}` as `0x${string}`;
    const [base, premium] = await client.readContract({ address: ETH_REGISTRAR, abi: registrarAbi, functionName: 'getRegisterPrice', args: [label, duration, MOCK_USDC] });
    await write('approve MockUSDC', { address: MOCK_USDC, abi: erc20Abi, functionName: 'approve', args: [ETH_REGISTRAR, base + premium] });
    const commitment = await client.readContract({ address: ETH_REGISTRAR, abi: registrarAbi, functionName: 'makeCommitment',
      args: [label, account.address, secret, zeroAddress, resolverAddress, duration, referrer] });
    await write('commit', { address: ETH_REGISTRAR, abi: registrarAbi, functionName: 'commit', args: [commitment] });
    const age = await client.readContract({ address: ETH_REGISTRAR, abi: registrarAbi, functionName: 'MIN_COMMITMENT_AGE' });
    console.log(`   waiting ${Number(age) + 15}s for the commitment to mature...`);
    await sleep((Number(age) + 15) * 1000);
    await write('register', { address: ETH_REGISTRAR, abi: registrarAbi, functionName: 'register',
      args: [label, account.address, secret, zeroAddress, resolverAddress, duration, MOCK_USDC, referrer] });
    const state = await client.readContract({ address: ETH_REGISTRY, abi: registryAbi, functionName: 'getState', args: [labelId] });
    tokenId = state.tokenId;
    console.log(`   ${fullName} registered, tokenId=${tokenId}`);

    console.log('\n[3/4] Deploying the agent-fleet UserRegistry subregistry...');
    const registry = await deployProxy(USER_REGISTRY_IMPL, userRegistryInitAbi,
      [[{ account: account.address, roleBitmap: ALL_ROLES }]], 'UserRegistry', 'UserRegistry');
    registryAddress = registry.address;
    deployBlock = registry.block;
    console.log(`   subregistry: ${registryAddress} (deploy block ${deployBlock})`);

    console.log('\n[4/4] Pointing the parent name at its subregistry...');
    await write('setSubregistry', { address: ETH_REGISTRY, abi: registryAbi, functionName: 'setSubregistry', args: [tokenId, registryAddress] });
  } else {
    // The parent is already registered. Two cases: a previous run of this script saved
    // its configuration (resume it), or the operator registered through the ENS app —
    // adopt the name by verifying ownership and deploying the missing fleet subregistry.
    if (existing) {
      console.log(`${fullName} is already registered; reusing saved configuration.`);
      tokenId = BigInt(existing.tokenId);
      resolverAddress = existing.resolver;
      registryAddress = existing.registry;
      deployBlock = BigInt(existing.registryDeployBlock);
    } else {
      console.log(`${fullName} is already registered. Adopting it: verifying ownership and provisioning the fleet subregistry...`);
      const state = await client.readContract({ address: ETH_REGISTRY, abi: registryAbi, functionName: 'getState', args: [labelId] });
      if (state.latestOwner.toLowerCase() !== account.address.toLowerCase()) {
        throw Error(`${fullName} is owned by ${state.latestOwner}, not the operator ${account.address}. Use the owner key or pick another label.`);
      }
      tokenId = state.tokenId;
      console.log(`   ownership verified, tokenId=${tokenId}`);
      const resolver = await deployProxy(PERMISSIONED_RESOLVER_IMPL, resolverInitAbi,
        [[{ account: account.address, roleBitmap: ALL_ROLES }], []], 'OwnedResolver', 'resolver');
      resolverAddress = resolver.address;
      console.log(`   resolver: ${resolverAddress}`);
      const registry = await deployProxy(USER_REGISTRY_IMPL, userRegistryInitAbi,
        [[{ account: account.address, roleBitmap: ALL_ROLES }]], 'UserRegistry', 'UserRegistry');
      registryAddress = registry.address;
      deployBlock = registry.block;
      console.log(`   subregistry: ${registryAddress} (deploy block ${deployBlock})`);
      await write('setSubregistry', { address: ETH_REGISTRY, abi: registryAbi, functionName: 'setSubregistry', args: [tokenId, registryAddress] });
      console.log('   parent now points at the fleet subregistry.');
    }
  }

  mkdirSync('.data', { recursive: true });
  const config: ParentConfig = {
    name: fullName, registry: registryAddress, resolver: resolverAddress,
    registryDeployBlock: deployBlock.toString(), tokenId: tokenId.toString(),
    owner: account.address, configuredAt: new Date().toISOString(),
  };
  writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n', { mode: 0o600 });
  console.log(`\nParent configuration written to ${configPath}`);
  console.log(JSON.stringify(config, null, 2));
  console.log('\nNext:');
  console.log(`  1. Start the live registry: npm run registry`);
  console.log(`  2. Grant maker wallets registrar access: npm run ens:setup -- --grant 0xMakerAddress`);
  console.log(`  3. Inspect anytime: npm run ens:inspect -- <subname>.${fullName}`);
}

main().catch(error => { console.error('\nENS setup failed:', error?.message ?? error); process.exit(1); });
