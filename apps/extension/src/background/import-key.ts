import { PrivateKey } from '@x402/hedera';
import { Mnemonic } from '@hiero-ledger/sdk';

type MirrorAccount = { key?: { key?: string; _type?: string } | null; evm_address?: string };

export function importKey(input: string, account?: MirrorAccount): PrivateKey {
  const hex = input.trim().replace(/^0x/i, '');
  let key: PrivateKey;
  if (/^[0-9a-f]{64}$/i.test(hex)) {
    // Raw bytes carry no curve identifier. Use the public account record, never guess.
    if (!account) throw Error('Enter the numeric testnet account ID when importing a raw key.');
    if (!account.key?.key) throw Error('This account has no published public key to verify on testnet.');
    const type = account.key._type;
    if (type !== 'ECDSA_SECP256K1' && type !== 'ED25519') throw Error('Only single-key ECDSA and Ed25519 accounts are supported.');
    try { key = type === 'ED25519' ? PrivateKey.fromStringED25519(hex) : PrivateKey.fromStringECDSA(hex); }
    catch { throw Error('Invalid raw private key for this account type.'); }
  } else {
    try { key = PrivateKey.fromStringDer(hex); }
    catch { throw Error('Enter a DER private key or a 32-byte raw hex private key.'); }
  }
  return verifyAccount(key, account);
}

function verifyAccount(key: PrivateKey, account?: MirrorAccount) {
  if (account && account.key?.key?.toLowerCase() !== key.publicKey.toStringRaw().toLowerCase()) {
    let matchesAlias = false;
    try { matchesAlias = !account.key?.key && account.evm_address?.toLowerCase() === `0x${key.publicKey.toEvmAddress().replace(/^0x/,'')}`; } catch { /* Ed25519 has no EVM alias. */ }
    if (!matchesAlias) throw Error('The key does not match this single-key testnet account.');
  }
  return key;
}

export async function generatePhrase() {
  return (await Mnemonic.generate12()).toString();
}

export async function phraseKey(input: string, account?: MirrorAccount) {
  const words = input.trim().toLowerCase().split(/\s+/);
  if (![12,24].includes(words.length)) throw Error('Enter a 12- or 24-word English recovery phrase.');
  let mnemonic: Mnemonic;
  try { mnemonic = await Mnemonic.fromWords(words); }
  catch { throw Error('Invalid recovery phrase. Check the words, their order and checksum.'); }
  const key = account?.key?._type === 'ED25519'
    ? await mnemonic.toStandardEd25519PrivateKey('', 0)
    : await mnemonic.toStandardECDSAsecp256k1PrivateKey('', 0);
  return verifyAccount(key, account);
}
