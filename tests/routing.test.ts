import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { Directory } from '../apps/registry/directory.js';
import { publicIP, x402Quote } from '../apps/registry/dispatch.js';
import { classify, localSkill, selectAgent } from '../packages/contracts/tasks.js';
import { taskAgent } from '../sponsors/ensv2.js';
import { legacyFills, parsePageContext, validateFills, type PageContext } from '../packages/contracts/page.js';

test('price previews preserve exact atomic amounts and distinguish absent quotes from free', () => {
  const encode = (amount: unknown) => Buffer.from(JSON.stringify({ x402Version: 2,
    accepts: [{ scheme: 'exact', asset: '0.0.1234', network: 'hedera:testnet', amount }] })).toString('base64');
  assert.match(x402Quote(encode('900719925474099312345')), /900719925474099312345 atomic units of 0.0.1234 on hedera:testnet/);
  for (const input of [undefined, 'invalid', encode('-2'), encode(1)]) assert.equal(x402Quote(input), 'Quote unavailable');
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
test('real local agents use a separate three-agent directory', () => {
  const db = new DatabaseSync(':memory:');
  const directory = new Directory(db, true, true);
  const agents = directory.list('user');
  assert.deepEqual(agents.map(agent => agent.skill), ['form', 'notes', 'thumbnail']);
  assert.ok(agents.every(agent => agent.endpoint.startsWith('http://127.0.0.1:4175/agents/')));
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
