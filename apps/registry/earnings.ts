import type { LedgerEntry, Listing } from '../../packages/contracts/tasks.js';

type Transfer = { account:string; amount:number };
type MirrorTx = {transaction_id:string;result:string;name:string;nonce:number;scheduled:boolean;transfers:Transfer[]};

export function verifiedRevenue(transactions:MirrorTx[], id:string, payer:string, recipient:string) {
  const rows = transactions.filter(t=>t.transaction_id===id && t.name==='CRYPTOTRANSFER' &&
    t.result==='SUCCESS' && t.nonce===0 && !t.scheduled);
  if (rows.length!==1 || payer===recipient || id.startsWith(`${payer}-`)) return;
  const moves = rows[0].transfers;
  const credits = moves.filter(t=>t.account===recipient), debits = moves.filter(t=>t.account===payer);
  if (credits.length===1 && debits.length===1 && Number.isSafeInteger(credits[0].amount) &&
      credits[0].amount>0 && credits[0].amount===-debits[0].amount) return String(credits[0].amount);
}

// Legacy exact-price rows sometimes have a real settlement ID but a missing amount.
// Reconcile only the matching transfer. A payout rotation or ambiguous transfer stays unknown.
const cache = new Map<string,{expires:number;value:Promise<string|undefined>}>();
export async function reconcileLedger(rows:LedgerEntry[], agents:Listing[]) {
  const recipients = new Map(agents.map(a=>[a.name,a.payTo]));
  return Promise.all(rows.map(async row=>{
    if (row.direction!=='revenue' || row.amountTinybars!=='0') return row;
    const recipient = recipients.get(row.agentName);
    const id = /^(\d+\.\d+\.\d+)@(\d+)\.(\d+)$/.exec(row.txId);
    if (id && recipient && row.asset==='0.0.0' && row.network==='hedera:testnet') {
      const mirrorId = id.slice(1).join('-'), key = `${mirrorId}:${row.counterparty}:${recipient}`;
      let hit = cache.get(key);
      if (!hit || hit.expires<=Date.now()) {
        const value = fetch(`https://testnet.mirrornode.hedera.com/api/v1/transactions/${mirrorId}`,{signal:AbortSignal.timeout(4500)})
          .then(async r=>r.ok ? verifiedRevenue((await r.json()).transactions,mirrorId,row.counterparty,recipient) : undefined).catch(()=>undefined);
        hit = {expires:Date.now()+120000,value};
        if (cache.size>=512) cache.delete(cache.keys().next().value!);
        cache.set(key,hit);
      }
      const amount = await hit.value;
      if (amount) return {...row,amountTinybars:amount};
    }
    return {...row,amountUnverified:true};
  }));
}
