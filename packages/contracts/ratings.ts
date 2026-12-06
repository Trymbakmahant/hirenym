import { encodeAbiParameters, concatHex, getCreate2Address, keccak256, parseAbi, stringToHex, type Address, type PublicClient } from 'viem';
import { creation, runtimeHash } from './ratings-artifact.js';

export const attestor = '0x9b4B627147Ddab413b1A6e72552EF6806Ab97D57';
export const factory = '0x4e59b44847b379578588920cA78FbF26c0B4956C';
export const salt = keccak256(stringToHex('HirePros / Sepolia completed-job ratings / v1'));
export const init = concatHex([creation, encodeAbiParameters([{type:'address'}],[attestor])]);
export const ratingsAddress = getCreate2Address({from:factory,salt,bytecode:init});
export const ratingsAbi = parseAbi(['function ratings(bytes32) view returns(uint128 positive,uint128 negative)',
  'function reviewed(bytes32) view returns(bool)', 'function attestor() view returns(address)',
  'function review(bytes32 node,bytes32 job,bool positive,uint8 v,bytes32 r,bytes32 s)']);
export async function ratingsActive(client:PublicClient) {
  if (await client.getChainId() !== 11155111) throw Error('Switch to Sepolia.');
  const code = await client.getCode({address:ratingsAddress});
  if (!code || code === '0x') return false;
  if (keccak256(code) !== runtimeHash || (await client.readContract({address:ratingsAddress,abi:ratingsAbi,functionName:'attestor'})).toLowerCase() !== attestor.toLowerCase())
    throw Error('Unexpected ratings contract. Do not sign.');
  return true;
}
export function completionDigest(node:`0x${string}`,job:`0x${string}`,buyer:Address) {
  return keccak256(encodeAbiParameters([{type:'uint256'},{type:'address'},{type:'bytes32'},{type:'bytes32'},{type:'address'}],
    [11155111n,ratingsAddress,node,job,buyer]));
}
