// ENSv2 write-side constants and ABI fragments for the maker mint flow. Mirror of
// scripts/ens-setup.ts — the dashboard talks to the same official Sepolia deployment,
// but every transaction here is signed by the maker's own connected wallet.
import { parseAbi } from 'viem';

export const VERIFIABLE_FACTORY = '0xda70306c98e97ece36f997a21368e53298572991' as const;
export const PERMISSIONED_RESOLVER_IMPL = '0x115eb53f0c60696633855f90b138178fb40b2b2c' as const;

export const ALL_ROLES = BigInt('0x' + '1'.repeat(64));
export const ROLE_REGISTRAR = 1n;

export const factoryAbi = parseAbi([
  'function deployProxy(address implementation, uint256 salt, bytes data) returns (address proxy)',
  'event ProxyDeployed(address indexed sender, address indexed proxyAddress, uint256 salt, address implementation)',
]);
export const resolverInitAbi = parseAbi([
  'function initialize((address account, uint256 roleBitmap)[] grants, bytes[] calls)',
]);
export const userRegistryAbi = parseAbi([
  'function hasRootRoles(uint256 roleBitmap, address account) view returns (bool)',
  'function register(string label, address owner, address registry, address resolver, uint256 roleBitmap, uint64 expiry) returns (uint256 tokenId)',
]);
export const resolverWriteAbi = parseAbi([
  'function setText(bytes name, string key, string value)',
  'function grantSetterRoles(bytes setter, address account) returns (bool)',
]);
