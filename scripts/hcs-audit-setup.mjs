// One-time setup for the registry's Hedera audit trail and HCS reviews.
// Reads a testnet private key from a local file, verifies the account, and
// creates (or verifies) the HCS topic. Prints only non-secret identifiers —
// never the key. Run: node scripts/hcs-audit-setup.mjs --account 0.0.12345 \
//   --key-file .data/hedera-audit.key [--topic 0.0.456]
import { readFileSync } from 'node:fs';
import { AccountId, Client, Hbar, PrivateKey, TopicCreateTransaction } from '@hiero-ledger/sdk';

const arg = name => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
const account = arg('account'), keyFile = arg('key-file') || '.data/hedera-audit.key', topic = arg('topic');
if (!account || !/^0\.0\.[1-9]\d{0,18}$/.test(account)) throw Error('Pass --account with a Hedera testnet account like 0.0.12345.');

const keyText = readFileSync(keyFile, 'utf8').trim();
let key;
try { key = PrivateKey.fromStringDer(keyText); }
catch { try { key = PrivateKey.fromStringECDSA(keyText); } catch { try { key = PrivateKey.fromStringED25519(keyText); } catch { throw Error('Key file is not a recognised Hedera private key (DER or raw hex).'); } } }

const mirror = 'https://testnet.mirrornode.hedera.com/api/v1';
const res = await fetch(`${mirror}/accounts/${account}`, { signal: AbortSignal.timeout(8000) });
if (!res.ok) throw Error(`Account ${account} not found on testnet.`);
const record = await res.json();
const balance = Number(record.balance?.balance || 0);
console.log(`account ${account} | balance ${balance / 1e8} HBAR`);
if (balance < 1_000_000) console.log('warning: under 0.01 HBAR — top up before creating a topic.');

const client = Client.forTestnet();
client.setOperator(AccountId.fromString(account), key);
let topicId = topic;
if (topicId) {
  if (!/^0\.0\.[1-9]\d{0,18}$/.test(topicId)) throw Error('--topic must look like 0.0.12345.');
  const check = await fetch(`${mirror}/topics/${topicId}`, { signal: AbortSignal.timeout(8000) });
  if (!check.ok) throw Error(`Topic ${topicId} not found on testnet.`);
  console.log(`topic ${topicId} exists — reusing.`);
} else {
  const tx = await new TopicCreateTransaction().setTopicMemo('hirepros audit + reviews').execute(client);
  const receipt = await tx.getReceipt(client);
  topicId = receipt.topicId?.toString();
  if (!topicId) throw Error('Topic creation failed.');
  console.log(`topic ${topicId} created — https://hashscan.io/testnet/topic/${topicId}`);
}
client.close();
console.log(JSON.stringify({ HEDERA_AUDIT_ACCOUNT: account, HEDERA_HCS_TOPIC: topicId }));
