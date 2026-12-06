import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { Directory } from '../apps/registry/directory.js';
import { publicIP } from '../apps/registry/dispatch.js';
import { classify, localSkill, selectAgent } from '../packages/contracts/tasks.js';
import { taskAgent } from '../sponsors/ensv2.js';
import { legacyFills, parsePageContext, validateFills, type PageContext } from '../packages/contracts/page.js';

test('an outside buyer can select a listed maker by a secondary skill', () => {
  const db = new DatabaseSync(':memory:');
  const dir = new Directory(db, false);
  dir.save({ name: 'studio.hirepro.eth', endpoint: 'https://example.org/task', demo: false, skill: 'notes', skills: ['notes', 'research'] });
  dir.manage('maker', 'studio.hirepro.eth', true);
  assert.equal(selectAgent(dir.list('new buyer'), 'research')?.name, 'studio.hirepro.eth');
  db.close();
});

test('only completed requester votes affect ranking; personal pause does not change another workspace', () => {
  const db = new DatabaseSync(':memory:');
  const dir = new Directory(db, true);
  const best = (owner:string) => selectAgent(dir.list(owner), classify('draft a reply'))!.name;
  const first = best('a'), id = dir.record('a', first);
  assert.equal(dir.rate('b', id, 'reject'), false);
  assert.equal(dir.rate('a', id, 'reject'), true);
  assert.equal(dir.rate('a', id, 'accept'), false);
  const second = best('a');
  assert.notEqual(second, first);
  dir.manage('a', second, false);
  assert.equal(best('a'), first);
  assert.equal(best('b'), second);
  db.close();
});

test('task metadata cannot silently override the published web origin', () => {
  const card = {name:'maker.eth',network:'sepolia' as const,endpoint:'https://maker.example/',context:''};
  const context = (taskPath:string) => JSON.stringify({hirepros:{skill:'email',taskPath}});
  assert.equal(taskAgent({...card,context:context('/task')}).endpoint, 'https://maker.example/task');
  assert.throws(() => taskAgent({...card,context:context('//other.example/task')}));
  for (const ip of ['127.0.0.1','10.1.2.3','169.254.169.254','::1','::ffff:127.0.0.1']) assert.equal(publicIP(ip),false);
});

const page: PageContext = {
  version: 1, origin: 'https://studio.example', title: 'Creator draft', description: '', headings: [],
  fields: [
    { id: 'f_head', label: 'Headline', description: '', kind: 'text', role: 'title', required: true, maxLength: 40 },
    { id: 'f_copy', label: 'Summary', description: 'Describe the video', kind: 'textarea', role: 'description', required: true },
    { id: 'f_category', label: 'Category', description: '', kind: 'select', role: 'other', required: false,
      options: [{ label: 'Tutorial', value: 'tutorial' }] }
  ]
};
test('page metadata informs ambiguous routing, while an explicit task wins', () => {
  assert.equal(classify('write a description', page), 'video');
  assert.equal(classify('research ENS', page), 'research');
  assert.equal(classify('draft an email', page), 'email');
  assert.equal(classify('Summarize this page', page), 'notes');
  assert.equal(classify('Generate a thumbnail of a robot', page), 'thumbnail');
  assert.equal(localSkill(classify('Write a video description', page)), 'form');
});
test('real local agents share one model, with three competing notes agents', () => {
  const db = new DatabaseSync(':memory:');
  const directory = new Directory(db, true, true);
  const agents = directory.list('user');
  assert.deepEqual(agents.map(agent => agent.skill).sort(), ['form', 'notes', 'notes', 'notes', 'thumbnail']);
  assert.deepEqual(agents.filter(agent => agent.skill === 'notes').map(agent => agent.name),
    ['notes-alpha.local.demo', 'notes-beta.local.demo', 'notes-gamma.local.demo']);
  assert.ok(agents.every(agent => agent.endpoint.startsWith('http://127.0.0.1:4175/agents/')));
  assert.ok(agents.every(agent => agent.accepted === 0 && agent.rejected === 0));
  db.close();
});
test('page context is bounded and strips values and arbitrary page properties', () => {
  assert.deepEqual(parsePageContext({ ...page, html: '<input>', cookies: 'private',
    fields: page.fields.map(field => ({ ...field, value: 'private draft', selector: '#account' })) }), page);
  assert.throws(() => parsePageContext({ ...page, origin: 'https://studio.example/?token=private' }));
  assert.throws(() => parsePageContext({ ...page, fields: [page.fields[0], page.fields[0]] }));
  assert.throws(() => parsePageContext({ ...page, fields: Array(13).fill(page.fields[0]) }));
  assert.throws(() => parsePageContext({ ...page, fields: [{ ...page.fields[0], kind: 'password' }] }));
});
test('agent changes are limited to the requested fields, lengths, and selection options', () => {
  const changes = [{ fieldId: 'f_head', value: 'ENS explained' }, { fieldId: 'f_category', value: 'tutorial' }];
  assert.deepEqual(validateFills(changes, page), changes);
  assert.throws(() => validateFills([{ fieldId: '#password', value: 'changed' }], page));
  assert.throws(() => validateFills([changes[0], changes[0]], page));
  assert.throws(() => validateFills([{ fieldId: 'f_head', value: 'x'.repeat(41) }], page));
  assert.throws(() => validateFills([{ fieldId: 'f_category', value: 'unknown' }], page));
  assert.throws(() => validateFills([{ fieldId: 'f_head', value: { html: '<script>' } }], page));
});
test('legacy output maps only to unambiguous detected fields', () => {
  assert.deepEqual(legacyFills('Plain text', undefined, page), [{ fieldId: 'f_copy', value: 'Plain text' }]);
  assert.deepEqual(legacyFills('Summary', { title: 'Title', description: 'Description' }, page),
    [{ fieldId: 'f_head', value: 'Title' }, { fieldId: 'f_copy', value: 'Description' }]);
  assert.deepEqual(legacyFills('Ambiguous text', undefined, { ...page, fields: [
    page.fields[1], { ...page.fields[1], id: 'f_second' }
  ] }), []);
});
test('directory tracks run metadata, payTo recipients, and Hedera ledger entries', () => {
  const db = new DatabaseSync(':memory:');
  const dir = new Directory(db, false);
  dir.save({ name: 'notes.maker.eth', skill: 'notes', endpoint: 'https://maker.example/notes', demo: false, payTo: '0.0.1234' });
  dir.manage('owner1', 'notes.maker.eth', true);
  const [listed] = dir.list('owner1');
  assert.equal(listed.payTo, '0.0.1234');
  const runId = dir.record('owner1', 'notes.maker.eth', { channel: 'extension', quote: '0.5 HBAR', latencyMs: 142 });
  assert.equal(dir.rate('owner1', runId, 'accept'), true);
  const [recent] = dir.recentRuns();
  assert.equal(recent.channel, 'extension');
  assert.equal(recent.quote, '0.5 HBAR');
  assert.equal(recent.latencyMs, 142);
  assert.equal(recent.verdict, 'accept');
  dir.addLedgerEntry({
    direction: 'revenue', agentName: 'notes.maker.eth', amountTinybars: '50000000',
    counterparty: '0.0.9999', purpose: 'Paid page notes', txId: '0.0.9999@1765000000.000000001',
  });
  const [entry] = dir.listLedger();
  assert.equal(entry.direction, 'revenue');
  assert.equal(entry.amountTinybars, '50000000');
  db.close();
});
