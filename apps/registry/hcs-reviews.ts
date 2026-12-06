import { AccountId, Client, Hbar, PrivateKey, TopicMessageSubmitTransaction, TransactionId } from '@hiero-ledger/sdk';
import { keccak256, namehash, stringToHex } from 'viem';
import type { PgDirectory } from './postgres.js';

const accountId = /^0\.0\.[1-9]\d{0,18}$/;
export function reviewConfig() {
  const payer = process.env.HEDERA_AUDIT_ACCOUNT, topic = process.env.HEDERA_HCS_TOPIC;
  if (payer && accountId.test(payer) && topic && accountId.test(topic) && process.env.HEDERA_AUDIT_KEY) return {payer,topic};
}
export function reviewMessage(id:string,name:string,verdict:'accept'|'reject') {
  return JSON.stringify({type:'hirepros.review.v1',job:keccak256(stringToHex(id)),ens:name,node:namehash(name),ensChainId:11155111,verdict});
}
export async function publishHcsReview(db:PgDirectory, owner:string,id:string,verdict:'accept'|'reject') {
  const config = reviewConfig();
  if (!config) throw Error('HCS reviews are not configured. No rating was published.');
  const review = await db.reserveHcsReview(owner,id,verdict,config.topic,()=>TransactionId.generate(AccountId.fromString(config.payer)).toString());
  const {topic,tx_id:txId} = review;
  let sequence = review.sequence;
  const message = reviewMessage(id,review.name,verdict);
  if (!sequence && !review.fresh) {
    // Recover a successful submission if the registry stopped before persisting its receipt.
    const mirror = 'https://testnet.mirrornode.hedera.com/api/v1';
    const res = await fetch(`${mirror}/transactions/${txId.replace('@','-').replace(/\.(?=\d+$)/,'-')}`, {signal:AbortSignal.timeout(6000)});
    if (res.ok) {
      const {transactions} = await res.json();
      const stamp = transactions?.find((t:{result:string})=>t.result==='SUCCESS')?.consensus_timestamp;
      if (typeof stamp === 'string' && /^\d+\.\d+$/.test(stamp)) {
        const response = await fetch(`${mirror}/topics/messages/${stamp}`,{signal:AbortSignal.timeout(6000)});
        if (response.ok) {
          const row = await response.json();
          if (row.topic_id===topic && Buffer.from(row.message,'base64').toString()===message) sequence=String(row.sequence_number);
        }
      }
    }
    if (!sequence) throw Error(`Review not confirmed yet. Check HashScan transaction ${txId} before retrying.`);
  }
  if (review.fresh) {
    const client = Client.forTestnet();
    try {
      client.setOperator(config.payer,PrivateKey.fromStringDer(process.env.HEDERA_AUDIT_KEY!));
      const tx = await new TopicMessageSubmitTransaction().setTopicId(topic).setMessage(message)
        .setMaxChunks(1).setMaxTransactionFee(new Hbar(1)).setTransactionId(TransactionId.fromString(txId))
        .setRegenerateTransactionId(false).execute(client);
      const receipt = await tx.getReceipt(client);
      sequence = receipt.topicSequenceNumber?.toString();
      if (receipt.status.toString() !== 'SUCCESS' || !sequence) throw Error();
    } catch { throw Error(`HCS confirmation unavailable. Check HashScan transaction ${txId}.`); }
    finally { client.close(); }
  }
  if (!review.sequence && sequence) await db.confirmHcsReview(id,txId,sequence,verdict);
  return {network:'hedera:testnet',topic,txId,sequence};
}
