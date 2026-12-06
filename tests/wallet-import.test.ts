import assert from 'node:assert/strict';
import test from 'node:test';
import { PrivateKey } from '@x402/hedera';
import { generatePhrase, importKey, phraseKey } from '../apps/extension/src/background/import-key.js';

test('a fresh phrase recovers the same key; invalid checksums and mismatched accounts fail', async () => {
  const phrase = await generatePhrase();
  assert.equal(phrase.split(' ').length,12);
  const key = await phraseKey(phrase);
  const account = {key:{key:key.publicKey.toStringRaw(), _type:'ECDSA_SECP256K1'}};
  assert.equal((await phraseKey(phrase.replaceAll(' ', '  '),account)).publicKey.toStringRaw(),account.key.key);
  await assert.rejects(phraseKey(phrase,{key:{...account.key,key:'different'}}),/does not match/);
  await assert.rejects(phraseKey(Array(12).fill('abandon').join(' ')), /checksum/);
});

for (const type of ['ECDSA_SECP256K1', 'ED25519']) {
  test(`imports raw ${type} keys only for the matching public testnet record`, async () => {
    const key = type === 'ED25519' ? await PrivateKey.generateED25519Async() : await PrivateKey.generateECDSAAsync();
    const raw = key.toStringRaw(), pub = key.publicKey.toStringRaw();
    const account = { key:{ _type:type, key:pub } };
    for (const value of [raw, `0x${raw}`, key.toStringDer()]) assert.equal(importKey(value,account).publicKey.toStringRaw(),pub);
    assert.equal(importKey(key.toStringDer()).publicKey.toStringRaw(),pub);
    assert.throws(() => importKey(raw), /account ID/);
    assert.throws(() => importKey(raw,{key:null}), /no published public key/);
    assert.throws(() => importKey(raw,{key:{_type:type,key:'different'}}), /does not match/);
  });
}
