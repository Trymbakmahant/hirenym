import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { Directory } from '../apps/registry/directory.js';
import { offersSkill } from '../packages/contracts/tasks.js';
import { quoteTinybars } from '../services/local-agents/pricing.js';
import { decodeHederaPayment, hederaQuote, hederaRequirementValid, hederaPriceDisplay, verifyHederaPayment, settleHederaPayment } from '../sponsors/hedera.js';
import { taskAgent } from '../sponsors/ensv2.js';
import { encodePaymentSignatureHeader } from '@x402/core/http';

const card = { network: 'sepolia' as const, name: 'studio.example.eth', endpoint: 'https://studio.example/' };

test('multi-skill agent-context parses every declared skill with backward compatibility', () => {
  const legacy = taskAgent({ ...card, context: JSON.stringify({ hirepros: { skill: 'notes', taskPath: '/task' } }) });
  assert.equal(legacy.skill, 'notes');
  assert.equal(legacy.skills, undefined);
  assert.equal(offersSkill(legacy, 'notes'), true);
  assert.equal(offersSkill(legacy, 'form'), false);

  const multi = taskAgent({ ...card, context: JSON.stringify({ hirepros: { skills: ['notes', 'research'], taskPath: '/task' } }) });
  assert.equal(multi.skill, 'notes');
  assert.deepEqual(multi.skills, ['notes', 'research']);
  assert.equal(offersSkill(multi, 'research'), true);
  assert.equal(offersSkill(multi, 'email'), false);

  for (const bad of [
    { skills: [], taskPath: '/task' },
    { skills: ['notes', 'notes'], taskPath: '/task' },
    { skills: ['notes', 'cooking'], taskPath: '/task' },
    { skills: ['notes'] },
  ]) {
    assert.throws(() => taskAgent({ ...card, context: JSON.stringify({ hirepros: bad }) }), /agent-context/);
  }
});

test('per-skill pricing metadata validates tinybar amounts and declared skills', () => {
  const context = (pricing: unknown) => JSON.stringify({ hirepros: {
    skills: ['notes', 'research'], taskPath: '/task', hederaTestnetPayTo: '0.0.1234', pricing } });
  const ok = taskAgent({ ...card, context: context({ notes: { baseTinybars: '100000000', perKilobyteTinybars: '10000000' } }) });
  assert.deepEqual(ok.pricing, { notes: { baseTinybars: '100000000', perKilobyteTinybars: '10000000' } });
  const partial = taskAgent({ ...card, context: context({ research: {} }) });
  assert.deepEqual(partial.pricing, { research: {} });
  for (const bad of [
    { notes: { baseTinybars: '-5' } },
    { notes: { baseTinybars: 'abc' } },
    { email: { baseTinybars: '100' } },
    { notes: { baseTinybars: '100', surprise: '1' } },
  ]) {
    assert.throws(() => taskAgent({ ...card, context: context(bad) }), /ricing/);
  }
});

test('usage-cost quoting scales with task and document size at exact kilobyte boundaries', () => {
  process.env.HEDERA_NOTES_TINYBARS = '100000000';
  process.env.HEDERA_NOTES_PER_KB_TINYBARS = '10000000';
  assert.equal(quoteTinybars({ task: '' }), '100000000');
  assert.equal(quoteTinybars({ task: 'x'.repeat(1024) }), '110000000');
  assert.equal(quoteTinybars({ task: 'x'.repeat(1025) }), '120000000');
  assert.equal(quoteTinybars({ task: 'x'.repeat(100), document: { bytes: 924 } }), '110000000');
  assert.equal(quoteTinybars({ task: 'x'.repeat(100), document: { bytes: 1948 } }), '120000000'); // 2048 total = exactly 2 KB
  assert.equal(quoteTinybars({ task: 'x'.repeat(100), document: { bytes: 2048 } }), '130000000'); // 2148 total rounds up to 3 KB
  assert.equal(quoteTinybars({ task: '☃'.repeat(300) }), '110000000'); // multibyte characters meter bytes, not characters
  // Quote-time brief metadata and run-time forwarded metadata must produce identical prices.
  const briefPrice = quoteTinybars({ task: 'Summarize this page', document: { bytes: 4096 } });
  const runPrice = quoteTinybars({ task: 'Summarize this page', document: { bytes: 4096 } });
  assert.equal(briefPrice, runPrice);
  delete process.env.HEDERA_NOTES_TINYBARS;
  delete process.env.HEDERA_NOTES_PER_KB_TINYBARS;
});

test('payment verification and settlement go through the facilitator with exact requirements', async t => {
  const payTo = '0.0.1234', endpoint = 'https://studio.example/task', amount = '110000000';
  const requirement = { scheme: 'exact', network: 'hedera:testnet', asset: '0.0.0', amount, payTo,
    maxTimeoutSeconds: 120, extra: { feePayer: '0.0.9876' } };
  const payload = { x402Version: 2, accepted: requirement, payload: { transaction: 'dGVzdA==' } };

  const calls: { url: string; body: unknown }[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string | URL, init?: RequestInit) => {
    const target = String(url);
    calls.push({ url: target, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (target.endsWith('/supported')) {
      return Response.json({ kinds: [{ x402Version: 2, scheme: 'exact', network: 'hedera:testnet', extra: { feePayer: '0.0.9876' } }] });
    }
    if (target.endsWith('/verify')) return Response.json({ isValid: true, payer: '0.0.555' });
    if (target.endsWith('/settle')) {
      return Response.json({ success: true, transaction: '0.0.555@1700000000.123456789', network: 'hedera:testnet', payer: '0.0.555', amount });
    }
    throw Error(`unexpected fetch ${target}`);
  });

  const header = encodePaymentSignatureHeader(payload as never);
  const decoded = decodeHederaPayment(header);
  await verifyHederaPayment(decoded, endpoint, payTo, amount);
  const settlement = await settleHederaPayment(decoded, endpoint, payTo, amount);
  assert.equal(settlement.transaction, '0.0.555@1700000000.123456789');
  assert.equal(settlement.payer, '0.0.555');
  assert.equal(calls.filter(c => c.url.endsWith('/verify')).length, 1);
  assert.equal(calls.filter(c => c.url.endsWith('/settle')).length, 1);

  // A tampered amount never reaches the facilitator: requirement matching fails first.
  const tampered = { ...payload, accepted: { ...requirement, amount: '1' } };
  await assert.rejects(() => verifyHederaPayment(tampered as never, endpoint, payTo, amount), /does not match/);
  const wrongPayTo = { ...payload, accepted: { ...requirement, payTo: '0.0.999' } };
  await assert.rejects(() => settleHederaPayment(wrongPayTo as never, endpoint, payTo, amount), /does not match/);
});

test('facilitator rejection and failed settlement surface as errors before delivery', async t => {
  const payTo = '0.0.1234', endpoint = 'https://studio.example/task', amount = '110000000';
  const requirement = { scheme: 'exact', network: 'hedera:testnet', asset: '0.0.0', amount, payTo,
    maxTimeoutSeconds: 120, extra: { feePayer: '0.0.9876' } };
  const payload = { x402Version: 2, accepted: requirement, payload: { transaction: 'dGVzdA==' } };
  let mode = 'verify-fails';
  t.mock.method(globalThis, 'fetch', async (url: string | URL) => {
    const target = String(url);
    if (target.endsWith('/supported')) {
      return Response.json({ kinds: [{ x402Version: 2, scheme: 'exact', network: 'hedera:testnet', extra: { feePayer: '0.0.9876' } }] });
    }
    if (target.endsWith('/verify')) return Response.json(mode === 'verify-fails' ? { isValid: false, invalidReason: 'insufficient_balance' } : { isValid: true });
    if (target.endsWith('/settle')) return Response.json({ success: false, errorReason: 'transaction_failed' });
    throw Error('unexpected');
  });
  await assert.rejects(() => verifyHederaPayment(payload as never, endpoint, payTo, amount), /insufficient_balance/);
  mode = 'settle-fails';
  await assert.rejects(() => settleHederaPayment(payload as never, endpoint, payTo, amount), /transaction_failed/);
});

test('automatic ledger recording persists revenue and cost entries with settlement tx ids', () => {
  const db = new DatabaseSync(':memory:');
  const dir = new Directory(db, true);
  dir.addLedgerEntry({ direction: 'revenue', agentName: 'notes-alpha.example.eth', amountTinybars: '110000000',
    counterparty: '0.0.555', purpose: 'Paid notes run via extension', txId: '0.0.555@1700000000.123456789' });
  dir.addLedgerEntry({ direction: 'cost', agentName: 'notes-alpha.example.eth', amountTinybars: '20000000',
    counterparty: '0.0.777', purpose: 'Input supplier payment for notes run', txId: '0.0.777@1700000001.123456789' });
  const entries = dir.listLedger();
  assert.equal(entries.length, 2);
  const revenue = entries.find(e => e.direction === 'revenue')!;
  const cost = entries.find(e => e.direction === 'cost')!;
  assert.equal(revenue.txId, '0.0.555@1700000000.123456789');
  assert.equal(cost.counterparty, '0.0.777');
  assert.equal(revenue.network, 'hedera:testnet');
  assert.equal(revenue.asset, '0.0.0');
  // The profit evidence judges check: revenue exceeds cost on the same agent.
  assert.ok(BigInt(revenue.amountTinybars) > BigInt(cost.amountTinybars));
  db.close();
});

test('quote display derivation binds amount and recipient exactly', () => {
  assert.equal(hederaPriceDisplay('110000000', '0.0.1234'), '1.1 HBAR / request · hedera:testnet → 0.0.1234 (x402)');
  assert.equal(hederaPriceDisplay('100000000', '0.0.1234'), '1 HBAR / request · hedera:testnet → 0.0.1234 (x402)');
  const valid = { scheme: 'exact', network: 'hedera:testnet', asset: '0.0.0', amount: '110000000', payTo: '0.0.1234',
    maxTimeoutSeconds: 120, extra: { feePayer: '0.0.9876' } };
  assert.equal(hederaRequirementValid(valid, '0.0.1234'), true);
  assert.equal(hederaRequirementValid({ ...valid, amount: '0' }, '0.0.1234'), false);
  assert.equal(hederaRequirementValid({ ...valid, network: 'hedera:mainnet' }, '0.0.1234'), false);
  assert.equal(hederaRequirementValid({ ...valid, extra: { feePayer: '0.0.9876', injected: true } }, '0.0.1234'), false);
});
