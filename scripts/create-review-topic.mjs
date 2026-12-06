import { AccountId, Client, Hbar, PrivateKey, TopicCreateTransaction } from '@hiero-ledger/sdk';

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || args.some(arg => arg !== '--submit')) throw Error('Usage: npm run hcs:topic [-- --submit]');
  const { HEDERA_AUDIT_ACCOUNT: account, HEDERA_AUDIT_KEY: secret } = process.env;
  if (!account || !/^0\.0\.[1-9]\d*$/.test(account) || !secret)
    throw Error('Set HEDERA_AUDIT_ACCOUNT and HEDERA_AUDIT_KEY (DER hex) in your local .env.');
  let key;
  try { key = PrivateKey.fromStringDer(secret.trim()); }
  catch { throw Error('Invalid DER private key. Use a fresh testnet account; never paste its key into chat.'); }

  const tx = new TopicCreateTransaction().setTopicMemo('HirePros agent reviews')
    .setSubmitKey(key.publicKey).setAdminKey(key.publicKey).setMaxTransactionFee(new Hbar(5));
  console.log(`Hedera TESTNET | payer ${account} | max fee 5 test HBAR\nSubmit/admin public key: ${key.publicKey.toStringDer()}`);
  if (!args.includes('--submit')) {
    console.log('Preview only. To create ONE new topic, run: npm run hcs:topic -- --submit');
    return;
  }
  const client = Client.forTestnet().setOperator(AccountId.fromString(account), key);
  try {
    const frozen = tx.freezeWith(client);
    console.log(`Creation transaction: https://hashscan.io/testnet/transaction/${frozen.transactionId}`);
    const response = await frozen.execute(client);
    const receipt = await response.getReceipt(client);
    if (receipt.status.toString() !== 'SUCCESS' || !receipt.topicId) throw Error('Topic not confirmed.');
    console.log(`HEDERA_HCS_TOPIC=${receipt.topicId}\nhttps://hashscan.io/testnet/topic/${receipt.topicId}`);
  } catch {
    throw Error('Creation not confirmed. Check the transaction on HashScan before retrying.');
  } finally { client.close(); }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
