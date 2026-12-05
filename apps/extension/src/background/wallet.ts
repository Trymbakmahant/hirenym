// The embedded HirePros wallet: a small Hedera testnet session wallet inside the
// extension. The private key lives only as AES-GCM ciphertext in chrome.storage.local,
// encrypted with a key derived from the owner's passcode. A decrypted copy exists only
// in this service worker's memory, only after unlock, and expires when idle.
import { PrivateKey, createClientHederaSigner } from '@x402/hedera';
import { ExactHederaScheme } from '@x402/hedera/exact/client';

const SESSION_MS = 30 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
const accountFormat = /^0\.0\.[1-9]\d{0,18}$/;

type Vault = { cipher: string; iv: string; salt: string };
type Policy = { maxPerPaymentTinybars: string; maxPerDayTinybars: string };
type Spend = { t: number; amount: string };

type WalletStore = {
  walletVault?: Vault; walletAccount?: string; walletPass?: { hash: string; salt: string };
  walletPolicy?: Policy; walletSpend?: Spend[];
};

const keys = ['walletVault', 'walletAccount', 'walletPass', 'walletPolicy', 'walletSpend'] as const;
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
async function passHash(passcode: string, salt: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`hirepros-wallet:${salt}:${passcode}`));
  return hex(digest);
}

export async function walletStatus() {
  const s = await store();
  return {
    configured: !!(s.walletVault && s.walletAccount),
    accountId: s.walletAccount,
    unlocked: !!session && session.expires > Date.now(),
    policy: s.walletPolicy ?? { maxPerPaymentTinybars: '100000000', maxPerDayTinybars: '500000000' },
  };
}

export async function walletSetup(accountId: string, privateKeyDer: string, passcode: string) {
  if (!accountFormat.test(accountId)) throw Error('Account id must look like 0.0.12345.');
  if (passcode.length < 6) throw Error('Choose a passcode of at least 6 characters.');
  let key: PrivateKey;
  try { key = PrivateKey.fromStringDer(privateKeyDer.trim()); } catch { throw Error('That private key is not valid DER hex.'); }
  const salt = random(16), iv = random(12), passSalt = random(16);
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: bytes(iv) }, await derive(passcode, salt), new TextEncoder().encode(key.toStringDer()));
  await chrome.storage.local.set({
    walletVault: { cipher: hex(cipher), iv, salt },
    walletAccount: accountId,
    walletPass: { hash: await passHash(passcode, passSalt), salt: passSalt },
    walletPolicy: { maxPerPaymentTinybars: '100000000', maxPerDayTinybars: '500000000' },
    walletSpend: [],
  });
  session = { key, expires: Date.now() + SESSION_MS };
  return walletStatus();
}

export async function walletForget() {
  session = undefined;
  await chrome.storage.local.remove([...keys]);
  return walletStatus();
}

async function unlockWith(passcode: string): Promise<PrivateKey> {
  const s = await store();
  if (!s.walletVault || !s.walletPass) throw Error('Set up the wallet in the extension popup first.');
  if (await passHash(passcode, s.walletPass.salt) !== s.walletPass.hash) throw Error('Wrong passcode.');
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(s.walletVault.iv) }, await derive(passcode, s.walletVault.salt), bytes(s.walletVault.cipher));
    const key = PrivateKey.fromStringDer(new TextDecoder().decode(plain));
    session = { key, expires: Date.now() + SESSION_MS };
    return key;
  } catch { throw Error('Wallet decryption failed.'); }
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

// The spending policy gate. Small payments inside an unlocked session sign silently;
// anything larger, or a locked wallet, demands the passcode. The rolling 24h cap is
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
  // Auto-approval never re-prompts; anything else unlocks (or re-verifies) with the passcode.
  const key = withinAuto && !passcode ? await sessionKey() : await sessionKey(passcode);
  const signer = createClientHederaSigner(s.walletAccount, key);
  const scheme = new ExactHederaScheme(signer);
  const signed = await scheme.createPaymentPayload(2, requirements as never);
  spend.push({ t: Date.now(), amount: requirements.amount });
  await chrome.storage.local.set({ walletSpend: spend.slice(-200) });
  return { x402Version: signed.x402Version, accepted: requirements, payload: signed.payload, ...(signed.extensions ? { extensions: signed.extensions } : {}) };
}

// Balance lookups go straight to the public testnet mirror node; no key material involved.
export async function walletBalance() {
  const s = await store();
  if (!s.walletAccount) throw Error('No wallet configured.');
  const res = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/accounts/${s.walletAccount}`, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw Error('Mirror node unavailable.');
  const data = await res.json() as { balance?: { balance?: number } };
  return { tinybars: String(data.balance?.balance ?? 0) };
}
