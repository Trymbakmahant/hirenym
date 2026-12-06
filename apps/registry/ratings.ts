import { createHash, randomBytes } from 'node:crypto';
import { namehash, stringToHex, keccak256, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { attestor, completionDigest } from '../../packages/contracts/ratings.js';
import type { PgDirectory } from './postgres.js';
import { ratingsAbi, ratingsActive, ratingsAddress } from '../../packages/contracts/ratings.js';
import { sepoliaClient } from '../../sponsors/ensv2.js';
import type { Listing } from '../../packages/contracts/tasks.js';

// A short public-read cache only. SQLite verdicts are never a fallback for a chain score.
let cache: {key:string; expires:number; values:Promise<Map<string,readonly [bigint,bigint]>>} | undefined;
export async function chainListings(list:Listing[]):Promise<Listing[]> {
  if (!list.length) return list;
  const key = JSON.stringify(list.map(a=>a.name));
  if (cache?.key !== key || cache.expires <= Date.now()) {
    const values = (async () => {
      const client = await sepoliaClient();
      const map = new Map<string,readonly [bigint,bigint]>();
      if (await ratingsActive(client)) {
        const result = await client.multicall({contracts:list.map(a => ({address:ratingsAddress,abi:ratingsAbi,functionName:'ratings' as const,args:[namehash(a.name)] as const}))});
        result.forEach((r,i) => { if (r.status === 'success') map.set(list[i].name,r.result); });
      }
      return map;
    })().catch(() => new Map<string,readonly [bigint,bigint]>());
    cache = {key,expires:Date.now()+15000,values};
  }
  const values = await cache.values;
  return list.map(a => ({...a,accepted:Number(values.get(a.name)?.[0] ?? 0),rejected:Number(values.get(a.name)?.[1] ?? 0),
    ratingSource:values.has(a.name) ? 'sepolia' : 'unavailable'}));
}

export function reviewReceipts(db:PgDirectory|undefined, key?:string) {
  const signer = key ? privateKeyToAccount(key.trim() as Hex) : undefined;
  if (signer && signer.address !== attestor) throw Error('Incorrect ratings attestor key.');
  const hash = (s:string) => createHash('sha256').update(s).digest('hex');
  return {
    enabled: !!signer,
    async issue(id:string,name:string) {
      if (!signer || !db) return undefined;
      const secret = randomBytes(32).toString('hex');
      await db.insertReceipt(hash(secret),keccak256(stringToHex(id)),name);
      return secret;
    },
    async redeem(secret:string,buyer:Address) {
      if (!signer || !db) throw Error('Registry completion signing is not configured.');
      // Atomic first redemption pins the review to a wallet; retries by that
      // wallet are safe even if a gas prompt was cancelled.
      const row = await db.bindReceipt(hash(secret),buyer);
      if (!row) throw Error('Invalid receipt or already bound to another wallet.');
      const node = namehash(row.name);
      return {...row,node,signature:await signer.signMessage({message:{raw:completionDigest(node,row.job,buyer)}})};
    },
  };
}
