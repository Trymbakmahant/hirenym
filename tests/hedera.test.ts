import assert from 'node:assert/strict';
import test from 'node:test';
import { hederaChallenge, hederaQuote, inspectHederaChallenge } from '../sponsors/hedera.js';
import { taskAgent } from '../sponsors/ensv2.js';

test('Hedera SDK quotes are bound to the ENS-published resource and recipient', async t => {
  const payTo = '0.0.1234';
  const maker = taskAgent({ network: 'sepolia', name: 'notes.example.eth', endpoint: 'https://example.org/',
    context: JSON.stringify({ hirepros: { skill: 'notes', taskPath: '/notes', hederaTestnetPayTo: payTo } }) });
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.equal(url, 'https://x402.org/facilitator/supported');
    return Response.json({ kinds: [{ x402Version: 2, scheme: 'exact', network: 'hedera:testnet', extra: { feePayer: '0.0.9876' } }] });
  });
  const header = await hederaChallenge(maker.endpoint, payTo, '9007199254740993');
  assert.match(hederaQuote(header, maker.endpoint, maker.payTo)!, /90071992\.54740993 HBAR.*0\.0\.1234/);
  assert.equal(hederaQuote(header, maker.endpoint, '0.0.999'), undefined);
  assert.deepEqual(inspectHederaChallenge(header, maker.endpoint, '0.0.999'), {error:'payout mismatch (ENS: 0.0.999, maker: 0.0.1234)'});
  assert.deepEqual(inspectHederaChallenge(header, maker.endpoint), {error:'payout mismatch (ENS: unset, maker: 0.0.1234)'});
  assert.equal(hederaQuote(header, 'https://elsewhere.example/notes', payTo), undefined);
  assert.equal(hederaQuote(header, maker.endpoint), undefined);
  const decoded = JSON.parse(Buffer.from(header, 'base64').toString());
  for (const change of [{ network: 'hedera:mainnet' }, { amount: '0' }, { asset: '0.0.6001' }, { extra: {} }]) {
    const bad = { ...decoded, accepts: [{ ...decoded.accepts[0], ...change }] };
    assert.equal(hederaQuote(Buffer.from(JSON.stringify(bad)).toString('base64'), maker.endpoint, payTo), undefined);
  }
});
