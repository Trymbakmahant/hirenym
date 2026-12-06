import { getCreate2Address, keccak256, parseAbi, stringToHex, type PublicClient } from 'viem';
import { initCode, runtimeHash } from './claimer-artifact';
import { ROLE_REGISTRAR, userRegistryAbi } from './ensv2-write';

export const fleetRegistry = '0xCB7aB64124ab05c145D143918FC99030136A8756';
export const deployer = '0x4e59b44847b379578588920cA78FbF26c0B4956C';
export const deployerHash = '0x2fa86add0aed31f33a762c9d88e807c475bd51d0f52bd0955754b2608f7e4989';
export const salt = keccak256(stringToHex('HirePros / public agent registration / v1'));
export const claimer = getCreate2Address({ from: deployer, salt, bytecode: initCode });
export const claimAbi = parseAbi([
  'function claim(string label, string endpoint, string context)',
  'error InvalidLabel()', 'error ReservedLabel()', 'error ClaimLimit()', 'error InvalidRecords()',
]);

export async function claimState(client: PublicClient) {
  if (client.chain?.id !== 11155111) throw Error('Switch to Sepolia.');
  const code = await client.getCode({ address: claimer });
  if (!code || code === '0x') return 'undeployed';
  if (keccak256(code) !== runtimeHash) throw Error('Unexpected claimer bytecode. Do not grant a role or sign a claim.');
  return await client.readContract({ address: fleetRegistry, abi: userRegistryAbi, functionName: 'hasRootRoles',
    args: [ROLE_REGISTRAR, claimer] }) ? 'active' : 'ungranted';
}
