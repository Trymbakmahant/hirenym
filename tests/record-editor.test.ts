import assert from 'node:assert/strict';
import test from 'node:test';
import { changedRecords, readDraft } from '../packages/contracts/record-editor.js';

const endpoint = 'https://maker.example';
const metadata = { extra: { version: 1 }, hirenym: { skills: ['notes','research'], taskPath: '/task',
  hederaTestnetPayTo: '0.0.123', pricing: { notes: { baseTinybars: '7', perKilobyteTinybars: '3' }, research: { baseTinybars: '9' } } } };
const context = JSON.stringify(metadata, null, 2);

test('unchanged and endpoint-only edits never rewrite context', () => {
  const draft = readDraft(endpoint, context);
  assert.deepEqual(changedRecords(endpoint, context, draft), []);
  assert.deepEqual(changedRecords(endpoint, context, {...draft, endpoint:'https://new.example'}), [['agent-endpoint[web]', 'https://new.example']]);
});

test('payout-only edit preserves legacy namespace, per-skill pricing and external metadata', () => {
  const writes = changedRecords(endpoint, context, {...readDraft(endpoint, context), payTo:'0.0.456'});
  assert.equal(writes.length, 1);
  assert.equal(writes[0][0], 'agent-context');
  assert.deepEqual(JSON.parse(writes[0][1]), {...metadata, hirenym:{...metadata.hirenym, hederaTestnetPayTo:'0.0.456'}});
});
