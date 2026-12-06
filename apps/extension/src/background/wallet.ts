// The embedded HirePros wallet: a small Hedera testnet session wallet inside the
// extension. The private key lives only as AES-GCM ciphertext in chrome.storage.local,
// encrypted with a key derived from the owner's passcode. A decrypted copy exists only
// in this service worker's memory, only after unlock, and expires when idle.
import { AccountId, Client, Hbar, PrivateKey, TransferTransaction, createClientHederaSigner } from '@x402/hedera';
import { ExactHederaScheme } from '@x402/hedera/exact/client';

const SESSION_MS = 30 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
const accountFormat = /^0\.0\.[1-9]\d{0,18}$/;

type Vault = { cipher: string; iv: string; salt: string };
type Policy = { maxPerPaymentTinybars: string; maxPerDayTinybars: string };
type Spend = { t: number; amount: string };
export type TaskEntry = { id: string; t: number; agent: string; skill: string; amount: string; reviewUrl?:string };

type WalletStore = {
  walletVault?: Vault; walletAccount?: string; walletPass?: { hash: string; salt: string };
  walletPolicy?: Policy; walletSpend?: Spend[]; walletAlias?: string; walletTasks?: TaskEntry[]; walletPasskey?: unknown;
};

const keys = ['walletVault', 'walletAccount', 'walletPass', 'walletPolicy', 'walletSpend', 'walletAlias', 'walletTasks', 'walletPasskey'] as const;
const store = () => chrome.storage.local.get([...keys]) as Promise<WalletStore>;

let session: { key: PrivateKey; expires: number } | undefined;

const bytes = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], b => parseInt(b, 16));
const hex = (buffer: ArrayBuffer | Uint8Array) => Array.from(new Uint8Array(buffer instanceof ArrayBuffer ? buffer : buffer.buffer), b => b.toString(16).padStart(2, '0')).join('');
const random = (n: number) => hex(crypto.getRandomValues(new Uint8Array(n)));

async function derive(passcode: string, salt: string): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(passcode), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: bytes(salt), iterations: 210000, hash: 'SHA-256' },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function walletStatus() {
  const s = await store();
  if (session && session.expires <= Date.now()) session = undefined;
  return {
    configured: !!s.walletVault,
    accountId: s.walletAccount,
    alias: s.walletAlias,
    unlocked: !!session && session.expires > Date.now(),
    policy: s.walletPolicy ?? { maxPerPaymentTinybars: '100000000', maxPerDayTinybars: '500000000' },
    tasks: session ? s.walletTasks ?? [] : [],
  };
}

export async function walletSetup(accountId: string, privateKeyDer: string, passcode: string) {
  if (accountId && !accountFormat.test(accountId)) throw Error('Account id must look like 0.0.12345.');
  let key: PrivateKey;
  try { key = PrivateKey.fromStringDer(privateKeyDer.trim()); } catch { throw Error('That private key is not valid DER hex.'); }
  if (!accountId) {
    let alias: string;
    try { alias = key.publicKey.toEvmAddress(); } catch { throw Error('Enter the numeric account ID for an Ed25519 key.'); }
    return saveWallet(key, passcode, { walletAlias: `0x${alias.replace(/^0x/,'')}` });
  }
  const res = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/accounts/${accountId}`, {signal:AbortSignal.timeout(8000)});
  if (!res.ok) throw Error('Could not verify that account on the testnet mirror node.');
  const record = await res.json();
  if (String(record.key?.key).toLowerCase() !== key.publicKey.toStringRaw().toLowerCase()) {
    let matches = false;
    try { matches = !record.key?.key && record.evm_address?.toLowerCase() === `0x${key.publicKey.toEvmAddress().replace(/^0x/,'')}`.toLowerCase(); } catch { /* Ed25519 has no EVM alias. */ }
    if (!matches) throw Error('The key does not match this single-key testnet account.');
  }
  return saveWallet(key, passcode, { walletAccount: accountId });
}

export async function walletCreate(passcode: string) {
  const key = await PrivateKey.generateECDSAAsync();
  return saveWallet(key, passcode, { walletAlias: `0x${key.publicKey.toEvmAddress().replace(/^0x/, '')}` });
}

async function saveWallet(key: PrivateKey, passcode: string, identity: { walletAccount?: string; walletAlias?: string }) {
  if ((await store()).walletVault) throw Error('A wallet already exists. Back it up before removing it.');
  if (passcode.length < 8) throw Error('Choose a passcode of at least 8 characters.');
  const salt = random(16), iv = random(12);
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: bytes(iv) }, await derive(passcode, salt), new TextEncoder().encode(key.toStringDer()));
  await chrome.storage.local.set({
    walletVault: { cipher: hex(cipher), iv, salt },
    ...identity,
    walletPolicy: { maxPerPaymentTinybars: '100000000', maxPerDayTinybars: '500000000' },
    walletSpend: [], walletTasks: [],
  });
  session = { key, expires: Date.now() + SESSION_MS };
  return walletStatus();
}

export async function walletForget() {
  await sessionKey();
  session = undefined;
  await chrome.storage.local.remove([...keys]);
  return walletStatus();
}

async function unlockWith(passcode: string): Promise<PrivateKey> {
  const s = await store();
  if (!s.walletVault) throw Error('Set up the wallet in the extension popup first.');
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(s.walletVault.iv) }, await derive(passcode, s.walletVault.salt), bytes(s.walletVault.cipher));
    const key = PrivateKey.fromStringDer(new TextDecoder().decode(plain));
    session = { key, expires: Date.now() + SESSION_MS };
    if (s.walletPass) await chrome.storage.local.remove('walletPass');
    return key;
  } catch { throw Error('Incorrect passcode or unreadable wallet.'); }
}

export async function walletUnlock(passcode: string) {
  await unlockWith(passcode);
  return walletStatus();
}

export async function walletLock() {
  session = undefined;
  return walletStatus();
}

export async function walletSetPolicy(policy: Policy) {
  await sessionKey();
  const valid = (v: unknown) => typeof v === 'string' && /^\d{1,19}$/.test(v);
  if (!valid(policy.maxPerPaymentTinybars) || !valid(policy.maxPerDayTinybars)) throw Error('Limits must be tinybar amounts.');
  await chrome.storage.local.set({ walletPolicy: policy });
  return walletStatus();
}

async function sessionKey(passcode?: string): Promise<PrivateKey> {
  if (session && session.expires > Date.now()) {
    session.expires = Date.now() + SESSION_MS;
    return session.key;
  }
  if (!passcode) throw Object.assign(Error('Passcode required.'), { code: 'passcode' });
  return unlockWith(passcode);
}

// Called after popup approval. Larger payments also require passcode re-verification. The rolling 24h cap is
// a hard ceiling either way — it is the owner's protection against a runaway session.
export async function walletSign(requirements: { amount?: unknown; network?: unknown; scheme?: unknown }, passcode?: string) {
  const s = await store();
  if (!s.walletVault || !s.walletAccount) throw Error('Set up the wallet in the extension popup first.');
  if (requirements.scheme !== 'exact' || requirements.network !== 'hedera:testnet'
    || typeof requirements.amount !== 'string' || !/^[1-9]\d{0,18}$/.test(requirements.amount)) {
    throw Error('Unsupported payment requirements.');
  }
  const amount = BigInt(requirements.amount);
  const policy = s.walletPolicy ?? { maxPerPaymentTinybars: '100000000', maxPerDayTinybars: '500000000' };
  const dayAgo = Date.now() - DAY_MS;
  const spend = (s.walletSpend ?? []).filter(e => e.t > dayAgo);
  const spentToday = spend.reduce((total, e) => total + BigInt(e.amount), 0n);
  if (spentToday + amount > BigInt(policy.maxPerDayTinybars)) {
    throw Error(`Daily spending limit reached (${policy.maxPerDayTinybars} tinybars per 24h). Adjust the wallet policy in the extension popup.`);
  }
  const withinAuto = amount <= BigInt(policy.maxPerPaymentTinybars) && !!session && session.expires > Date.now();
  if (!withinAuto && !passcode) throw Object.assign(Error('Passcode required.'), { code: 'passcode' });
  if (requirements && (requirements as { asset?: unknown }).asset !== '0.0.0') throw Error('Only testnet HBAR payments are supported.');
  const key = passcode ? await unlockWith(passcode) : await sessionKey();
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
  if (!s.walletAccount && data.account && accountFormat.test(data.account)) await chrome.storage.local.set({ walletAccount: data.account });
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
