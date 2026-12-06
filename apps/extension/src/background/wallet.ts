// The embedded HirePros wallet: a small Hedera testnet session wallet inside the
// extension. The private key lives only as AES-GCM ciphertext in chrome.storage.local,
// encrypted with a key derived from the owner's passcode. A decrypted copy exists only
// in the worker during use. The short-lived unlock credential stays in trusted session storage.
import { AccountId, Client, Hbar, PrivateKey, TransferTransaction, createClientHederaSigner } from '@x402/hedera';
import { ExactHederaScheme } from '@x402/hedera/exact/client';
import { Buffer } from 'buffer/index.js';
import { importKey, phraseKey } from './import-key.js';

// The x402 signer uses global Buffer.from to base64-encode signed transaction bytes.
globalThis.Buffer ??= Buffer as typeof globalThis.Buffer;

const SESSION_MS = 15 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
const accountFormat = /^0\.0\.[1-9]\d{0,18}$/;

type Vault = { cipher: string; iv: string; salt: string };
type Policy = { maxPerPaymentTinybars: string; maxPerDayTinybars: string };
type Spend = { t: number; amount: string };
export type TaskEntry = {
  id: string;
  t: number;
  agent: string;
  skill: string;
  amount: string;
  txId?: string;
  verdict?: 'accept' | 'reject';
  hcsTxId?: string;
};

type WalletStore = {
  walletVault?: Vault; walletAccount?: string; walletPass?: { hash: string; salt: string };
  walletPolicy?: Policy; walletSpend?: Spend[]; walletAlias?: string; walletTasks?: TaskEntry[]; walletPasskey?: unknown;
};

const keys = ['walletVault', 'walletAccount', 'walletPass', 'walletPolicy', 'walletSpend', 'walletAlias', 'walletTasks', 'walletPasskey'] as const;
const store = () => chrome.storage.local.get([...keys]) as Promise<WalletStore>;

type Unlock = { wrappingKey: string; expires: number };
export const lockAlarm = 'walletUnlockExpiry';
async function activeUnlock(): Promise<Unlock | undefined> {
  const { walletUnlock: unlock } = await chrome.storage.session.get('walletUnlock') as { walletUnlock?: Unlock };
  return unlock && unlock.expires > Date.now() ? unlock : undefined;
}
export async function expireUnlock() {
  if (!await activeUnlock()) await chrome.storage.session.remove('walletUnlock');
}
async function startUnlock(key: CryptoKey) {
  const expires = Date.now() + SESSION_MS;
  await chrome.alarms.create(lockAlarm, { when: expires });
  await chrome.storage.session.set({ walletUnlock: { wrappingKey: hex(await crypto.subtle.exportKey('raw', key)), expires } });
}

const bytes = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], b => parseInt(b, 16));
const hex = (buffer: ArrayBuffer | Uint8Array) => Array.from(new Uint8Array(buffer instanceof ArrayBuffer ? buffer : buffer.buffer), b => b.toString(16).padStart(2, '0')).join('');
const random = (n: number) => hex(crypto.getRandomValues(new Uint8Array(n)));

async function derive(passcode: string, salt: string): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(passcode), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: bytes(salt), iterations: 210000, hash: 'SHA-256' },
    material, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}

export async function walletStatus() {
  const s = await store();
  const unlocked = !!s.walletVault && !!await activeUnlock();
  return {
    configured: !!s.walletVault,
    accountId: s.walletAccount,
    alias: s.walletAlias,
    unlocked,
    policy: s.walletPolicy ?? { maxPerPaymentTinybars: '100000000', maxPerDayTinybars: '500000000' },
    tasks: unlocked ? s.walletTasks ?? [] : [],
  };
}

async function resolveImport(accountId: string, input: string, phrase: boolean) {
  if (accountId && !accountFormat.test(accountId)) throw Error('Account id must look like 0.0.12345.');
  if (!accountId) {
    const key = phrase ? await phraseKey(input) : importKey(input);
    let alias: string;
    try { alias = key.publicKey.toEvmAddress(); } catch { throw Error('Enter the numeric account ID for an Ed25519 key.'); }
    return {key, identity:{ walletAlias: `0x${alias.replace(/^0x/,'')}` }};
  }
  const res = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/accounts/${accountId}`, {signal:AbortSignal.timeout(8000)});
  if (!res.ok) throw Error('Could not verify that account on the testnet mirror node.');
  const record = await res.json();
  if (!record || record.account !== accountId) throw Error('The mirror node did not confirm this account ID.');
  const key = phrase ? await phraseKey(input, record) : importKey(input, record);
  return {key, identity:{ walletAccount: accountId }};
}

export async function previewImport(accountId: string, input: string, phrase: boolean) {
  return (await resolveImport(accountId,input,phrase)).identity;
}

export async function walletSetup(accountId: string, input: string, passcode: string, phrase: boolean) {
  const {key,identity} = await resolveImport(accountId,input,phrase);
  return saveWallet(key, passcode, identity);
}

async function saveWallet(key: PrivateKey, passcode: string, identity: { walletAccount?: string; walletAlias?: string }) {
  if ((await store()).walletVault) throw Error('A wallet already exists. Back it up before removing it.');
  if (passcode.length < 8) throw Error('Choose a passcode of at least 8 characters.');
  const salt = random(16), iv = random(12);
  const wrappingKey = await derive(passcode, salt);
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: bytes(iv) }, wrappingKey, new TextEncoder().encode(key.toStringDer()));
  await chrome.storage.local.set({
    walletVault: { cipher: hex(cipher), iv, salt },
    ...identity,
    walletPolicy: { maxPerPaymentTinybars: '100000000', maxPerDayTinybars: '500000000' },
    walletSpend: [], walletTasks: [],
  });
  await startUnlock(wrappingKey);
  return walletStatus();
}

export async function walletForget() {
  await sessionKey();
  await walletLock();
  await chrome.storage.local.remove([...keys,'walletSepoliaAddress']);
  return walletStatus();
}

async function unlockWith(passcode: string): Promise<PrivateKey> {
  const s = await store();
  if (!s.walletVault) throw Error('Set up the wallet in the extension popup first.');
  try {
    const wrappingKey = await derive(passcode, s.walletVault.salt);
    const key = await decryptVault(s.walletVault, wrappingKey);
    await startUnlock(wrappingKey);
    if (s.walletPass) await chrome.storage.local.remove('walletPass');
    return key;
  } catch { throw Error('Incorrect passcode or unreadable wallet.'); }
}

export async function walletUnlock(passcode: string) {
  await unlockWith(passcode);
  return walletStatus();
}

export async function walletLock() {
  await chrome.storage.session.remove('walletUnlock');
  await chrome.alarms.clear(lockAlarm);
  return walletStatus();
}

export async function walletSetPolicy(policy: Policy) {
  await sessionKey();
  const valid = (v: unknown) => typeof v === 'string' && /^\d{1,19}$/.test(v);
  if (!valid(policy.maxPerPaymentTinybars) || !valid(policy.maxPerDayTinybars)) throw Error('Limits must be tinybar amounts.');
  await chrome.storage.local.set({ walletPolicy: policy });
  return walletStatus();
}

async function decryptVault(vault: Vault, key: CryptoKey) {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(vault.iv) }, key, bytes(vault.cipher));
  return PrivateKey.fromStringDer(new TextDecoder().decode(plain));
}
async function sessionKey(): Promise<PrivateKey> {
  const unlock = await activeUnlock(), { walletVault } = await store();
  if (!unlock || !walletVault) throw Error('Wallet locked. Unlock it to continue.');
  const key = await crypto.subtle.importKey('raw', bytes(unlock.wrappingKey), 'AES-GCM', false, ['decrypt']);
  return decryptVault(walletVault, key);
}

// Only the trusted wallet review can approve; the rolling daily limit is always enforced.
export async function walletSign(requirements: { amount?: unknown; network?: unknown; scheme?: unknown; payTo?: unknown }, confirmedLarge: boolean) {
  const s = await store();
  if (!s.walletVault || !s.walletAccount) throw Error('Set up the wallet in the extension popup first.');
  if (requirements.scheme !== 'exact' || requirements.network !== 'hedera:testnet'
    || typeof requirements.amount !== 'string' || !/^[1-9]\d{0,18}$/.test(requirements.amount)) {
    throw Error('Unsupported payment requirements.');
  }
  const amount = BigInt(requirements.amount);
  if (requirements.payTo === s.walletAccount) throw Error('The buyer and maker have the same account. Use a separate funded testnet buyer wallet.');
  const policy = s.walletPolicy ?? { maxPerPaymentTinybars: '100000000', maxPerDayTinybars: '500000000' };
  const dayAgo = Date.now() - DAY_MS;
  const spend = (s.walletSpend ?? []).filter(e => e.t > dayAgo);
  const spentToday = spend.reduce((total, e) => total + BigInt(e.amount), 0n);
  if (spentToday + amount > BigInt(policy.maxPerDayTinybars)) {
    throw Error(`Daily spending limit reached (${policy.maxPerDayTinybars} tinybars per 24h). Adjust the wallet policy in the extension popup.`);
  }
  if (amount > BigInt(policy.maxPerPaymentTinybars) && !confirmedLarge) throw Error('Confirm the above-limit amount in your wallet.');
  if (requirements && (requirements as { asset?: unknown }).asset !== '0.0.0') throw Error('Only testnet HBAR payments are supported.');
  const key = await sessionKey();
  const signer = createClientHederaSigner(s.walletAccount, key);
  const scheme = new ExactHederaScheme(signer);
  const signed = await scheme.createPaymentPayload(2, requirements as never);
  spend.push({ t: Date.now(), amount: requirements.amount });
  await chrome.storage.local.set({ walletSpend: spend });
  return { x402Version: signed.x402Version, accepted: requirements, payload: signed.payload, ...(signed.extensions ? { extensions: signed.extensions } : {}) };
}

// Balance lookups go straight to the public testnet mirror node; no key material involved.
export async function walletBalance() {
  await sessionKey();
  const s = await store();
  const id = s.walletAccount || s.walletAlias;
  if (!id) throw Error('No wallet configured.');
  const res = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/accounts/${id}`, { signal: AbortSignal.timeout(8000) });
  if (res.status === 404 && !s.walletAccount && s.walletAlias) return { tinybars: '0' };
  if (!res.ok) throw Error('Mirror node unavailable.');
  const data = await res.json() as { account?: string; balance?: { balance?: number } };
  const resolvedAccount = s.walletAccount || (data.account && accountFormat.test(data.account) ? data.account : undefined);
  if (!s.walletAccount && resolvedAccount) await chrome.storage.local.set({ walletAccount: resolvedAccount });
  if (!Number.isSafeInteger(data.balance?.balance)) throw Error('Mirror balance unavailable.');
  return { tinybars: String(data.balance!.balance), accountId: data.account };
}

export async function walletExport(passcode: string) {
  return (await unlockWith(passcode)).toStringDer();
}

export async function walletSend(recipient: string, amount: string, passcode: string) {
  if (!accountFormat.test(recipient) && !/^0x[a-fA-F0-9]{40}$/.test(recipient)) throw Error('Enter a testnet account ID or EVM address.');
  if (!/^[1-9]\d{0,18}$/.test(amount) || BigInt(amount) > 9223372036854775807n) throw Error('Invalid transfer amount.');
  const key = await unlockWith(passcode);
  const s = await store();
  if (!s.walletAccount) throw Error('Receive testnet HBAR and refresh the balance first.');
  if (recipient === s.walletAccount || recipient.toLowerCase() === s.walletAlias?.toLowerCase()) throw Error('Choose a different recipient.');
  const to = recipient.startsWith('0x') ? AccountId.fromEvmAddress(0, 0, recipient) : AccountId.fromString(recipient);
  const client = Client.forTestnet();
  try {
    client.setOperator(s.walletAccount, key);
    const response = await new TransferTransaction().setMaxTransactionFee(Hbar.fromTinybars(100000000))
      .addHbarTransfer(s.walletAccount, Hbar.fromTinybars(`-${amount}`)).addHbarTransfer(to, Hbar.fromTinybars(amount)).execute(client);
    const id = response.transactionId.toString();
    try {
      const receipt = await response.getReceipt(client);
      if (receipt.status.toString() !== 'SUCCESS') throw Error('Not successful.');
    } catch { throw Error(`Check transaction ${id} on HashScan before retrying.`); }
    return id;
  } finally { client.close(); }
}

export async function rememberTask(identity: string, entry: TaskEntry) {
  const s = await store();
  if ((s.walletAlias || s.walletAccount) !== identity || !s.walletVault) return;
  const tasks = s.walletTasks ?? [];
  if (tasks.some(t => t.id === entry.id)) return;
  await chrome.storage.local.set({ walletTasks: [entry, ...tasks] });
}

export async function markTaskVerdict(id: string, verdict: 'accept' | 'reject', hcsTxId?:string) {
  const s = await store();
  if (!s.walletVault || !s.walletTasks?.length) return;
  let changed = false;
  const walletTasks = s.walletTasks.map(task => {
    if (task.id !== id || (task.verdict === verdict && task.hcsTxId===hcsTxId)) return task;
    changed = true;
    return { ...task, verdict, ...(hcsTxId && {hcsTxId}) };
  });
  if (changed) await chrome.storage.local.set({ walletTasks });
}
