import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ConnectButton } from '@rainbow-me/rainbowkit';
import { useAccount, usePublicClient, useWalletClient } from 'wagmi';
import { concatHex, keccak256, namehash, parseSignature, verifyMessage, type Hex } from 'viem';
import { normalize } from 'viem/ens';
import { attestor, completionDigest, factory, init, ratingsAbi, ratingsActive, ratingsAddress, salt } from '../../../packages/contracts/ratings';
import { deployerHash } from './public-claims';
import { api } from './api';

const explorer = 'https://sepolia.etherscan.io';
export function AgentReputation({ defaultName = 'beta.hirepro.eth', secret }: {defaultName?:string;secret?:string}) {
  const [name,setName] = useState(defaultName), [lookup,setLookup] = useState(defaultName);
  const [message,setMessage] = useState(''), [busy,setBusy] = useState(false), [tx,setTx] = useState<Hex>();
  const client = usePublicClient({chainId:11155111});
  const {address,chainId} = useAccount();
  const {data:wallet} = useWalletClient();
  const active = useQuery({queryKey:['ratings-active',ratingsAddress],queryFn:()=>ratingsActive(client!),enabled:!!client,retry:1});
  const config = useQuery({queryKey:['ratings-config'],queryFn:()=>api<{signingEnabled:boolean}>('ratings-config'),retry:1});
  const counts = useQuery({queryKey:['ratings-count',ratingsAddress,lookup],queryFn:async()=>{
    const node = namehash(normalize(lookup));
    return client!.readContract({address:ratingsAddress,abi:ratingsAbi,functionName:'ratings',args:[node]});
  },enabled:active.data===true && !active.isError,retry:1});
  async function submit(positive?:boolean) {
    if (!wallet || !address || !client || busy) return;
    setBusy(true);setMessage('');setTx(undefined);
    try {
      if (chainId !== 11155111 || await wallet.getChainId() !== 11155111) throw Error('Switch your wallet to Sepolia.');
      const deployed = await ratingsActive(client);
      let hash:Hex;
      if (positive === undefined) {
        if (deployed) { await active.refetch(); return; }
        const code = await client.getCode({address:factory});
        if (!code || keccak256(code)!==deployerHash) throw Error('Unexpected deterministic deployer.');
        hash = await wallet.sendTransaction({to:factory,data:concatHex([salt,init])});
      } else {
        if (!deployed || !secret) throw Error('Requires an active contract and a completed job receipt.');
        const proof = await api<{node:Hex;job:Hex;name:string;signature:Hex}>('review-receipt',{secret,buyer:address});
        if (proof.node !== namehash(normalize(defaultName)) || !await verifyMessage({address:attestor,message:{raw:completionDigest(proof.node,proof.job,address)},signature:proof.signature}))
          throw Error('Invalid completion receipt. Do not sign.');
        if (await client.readContract({address:ratingsAddress,abi:ratingsAbi,functionName:'reviewed',args:[proof.job]})) throw Error('This job already has a confirmed review.');
        const sig = parseSignature(proof.signature);
        const {request} = await client.simulateContract({account:address,address:ratingsAddress,abi:ratingsAbi,functionName:'review',
          args:[proof.node,proof.job,positive,27+Number(sig.yParity),sig.r,sig.s]});
        hash = await wallet.writeContract(request);
      }
      setTx(hash);setMessage('Submitted. Waiting for Sepolia confirmation…');
      if ((await client.waitForTransactionReceipt({hash})).status!=='success') throw Error('Transaction reverted.');
      if (!(await active.refetch()).data) throw Error('Ratings bytecode not yet verified.');
      await counts.refetch();
      setMessage(positive===undefined?'Ratings contract active on Sepolia.':'Your review is confirmed on Sepolia.');
    } catch(e) { setMessage(e instanceof Error ? e.message.slice(0,300) : 'Could not complete the transaction.'); }
    finally {setBusy(false);}
  }
  const [yes,no] = counts.data ?? [0n,0n];
  return <section className="panel-box stack"><h2 className="panel-heading">Onchain agent reputation</h2>
    <p>Look up an ENS name without connecting a wallet. Reviews follow the name, including after ownership changes.</p>
    {!secret && <form onSubmit={e=>{e.preventDefault();try{const n=normalize(name.trim());if(!n.endsWith('.eth'))throw Error();setLookup(n);setMessage('');if(n===lookup)void counts.refetch();}catch{setMessage('Enter a valid .eth agent name.');}}}>
      <label>Sepolia ENS name <input value={name} onChange={e=>setName(e.target.value)} required /></label> <button>Look up</button></form>}
    <strong>{lookup}: {active.isError ? 'Could not verify the contract' : active.isPending ? 'Checking Sepolia…' : !active.data ? 'Contract not activated' :
      counts.isError ? 'Rating lookup failed' : !counts.data ? 'Reading…' : yes+no===0n ? 'Not rated yet · 0 reviews' :
      `${(100n*yes+(yes+no)/2n)/(yes+no)}% positive · ${yes} accepted / ${no} rejected`}</strong>
    <a href={`${explorer}/address/${ratingsAddress}`} target="_blank" rel="noreferrer">Inspect Sepolia ratings contract ↗</a>
    {active.data===false && !active.isError && <div><p>One-time deployment. Anyone may pay the Sepolia gas; deploying does not give control over ratings.</p>
      <ConnectButton showBalance={false}/><button disabled={!wallet || busy} onClick={()=>void submit()}>Deploy ratings on Sepolia</button></div>}
    {config.data?.signingEnabled===false && <p>Registry completion signing is not configured. New runs cannot issue review receipts yet.</p>}
    {secret && <div><p>This private job receipt is bound to the first wallet that redeems it. Do not share this link. Publishing makes your Sepolia address and verdict public.</p><ConnectButton showBalance={false}/>
      <button disabled={!wallet || busy || !active.data} onClick={()=>void submit(true)}>Publish positive review</button>{' '}
      <button disabled={!wallet || busy || !active.data} onClick={()=>void submit(false)}>Publish negative review</button></div>}
    <p role="status">{message} {tx && <a href={`${explorer}/tx/${tx}`} target="_blank" rel="noreferrer">View transaction ↗</a>}</p>
  </section>;
}
