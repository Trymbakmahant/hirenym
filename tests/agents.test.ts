import assert from 'node:assert/strict';
import test from 'node:test';
import type { PageContext } from '../packages/contracts/page.js';
import { parseImageArtifact } from '../packages/contracts/image.js';
import { fillForm } from '../services/local-agents/form.js';
import { pageNotes } from '../services/local-agents/notes.js';
import { generateThumbnail } from '../services/local-agents/thumbnail.js';

const page: PageContext = {
  version: 1, origin: 'https://example.com', title: 'Video editor', description: '', headings: [],
  fields: [{ id: 'f_title', label: 'Title', description: '', kind: 'text', role: 'title', required: true, maxLength: 30 }]
};
test('form agent sends a constrained schema and rejects fabricated model field IDs', async t => {
  let modelOutput = { result: 'Ready', fills: [{ fieldId: 'f_title', value: 'ENS explained' }] };
  t.mock.method(globalThis, 'fetch', async (_url: unknown, options: RequestInit) => {
    const request = JSON.parse(String(options.body));
    assert.equal(request.stream, false);
    assert.deepEqual(request.format.properties.fills.items.properties.fieldId.enum, ['f_title']);
    assert.equal(JSON.parse(request.messages[1].content).page.fields[0].maxLength, 30);
    return Response.json({ message: { content: JSON.stringify(modelOutput) } });
  });
  assert.deepEqual((await fillForm('Write a title about ENS', page)).fills, modelOutput.fills);
  modelOutput = { result: 'Ready', fills: [{ fieldId: '#password', value: 'should not apply' }] };
  await assert.rejects(() => fillForm('Write a title', page), /unknown/);
});
test('notes require captured page text and return no form changes', async t => {
  await assert.rejects(() => pageNotes('Summarize this page', page), /visible page text/);
  t.mock.method(globalThis, 'fetch', async (_url: unknown, options: RequestInit) => {
    const request = JSON.parse(String(options.body));
    const input = JSON.parse(request.messages[1].content);
    assert.equal(input.content, 'ENS maps readable names to addresses.');
    assert.ok(!('fields' in input));
    return Response.json({ message: { content: JSON.stringify({ title: 'ENS basics', notes: ['Names map to addresses.'] }) } });
  });
  const result = await pageNotes('Summarize this page', { ...page, content: 'ENS maps readable names to addresses.' });
  assert.match(result.result, /Names map to addresses/);
  assert.deepEqual(result.fills, []);
});
test('notes preserve usable bullets when the model exceeds the display limits', async t => {
  const notes: unknown[] = [null, '   ', 'x'.repeat(601), 'two', 'three', 'four', 'five', 'six', 'seven'];
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    message: { content: JSON.stringify({ title: 'T'.repeat(161), notes }) }
  }));
  const context = { ...page, content: 'Visible page text.' };
  const { result, fills } = await pageNotes('Summarize', context);
  const [title, bullets] = result.split('\n\n');
  assert.equal(title.length, 160);
  assert.equal(bullets.split('\n').length, 6);
  assert.equal(bullets.split('\n')[0].slice(2).length, 600);
  assert.ok(bullets.endsWith('six'));
  assert.deepEqual(fills, []);
  notes.splice(0, notes.length, null, '   ');
  await assert.rejects(() => pageNotes('Summarize', context), /no readable bullet points/);
});
test('missing model and free image quota errors remain actionable', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: 'missing model' }, { status: 404 }));
  await assert.rejects(() => fillForm('Write a title', page), /ollama pull/);
  t.mock.restoreAll();
  let count = 0;
  t.mock.method(globalThis, 'fetch', async () => { count++; return Response.json({ error: 'limit' }, { status: 402 }); });
  await assert.rejects(() => generateThumbnail('A green robot'), /No payment was made/);
  assert.equal(count, 1);
});
test('thumbnail agent retries a temporary outage with the same prompt and seed', async t => {
  const urls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: URL) => {
    urls.push(url.href);
    return urls.length === 1 ? new Response(null, { status: 503, headers: { 'Retry-After': '0' } })
      : new Response(new Uint8Array([0xff, 0xd8, 0xff, 0]), { headers: { 'Content-Type': 'image/jpeg' } });
  });
  assert.ok((await generateThumbnail('A green robot')).image);
  assert.equal(urls.length, 2);
  assert.equal(urls[0], urls[1]);
});
test('thumbnail agent does not retry ahead of a long provider cooldown', async t => {
  const stub = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503, headers: { 'Retry-After': '900' } }));
  await assert.rejects(generateThumbnail('A green robot'), /Retry in 900s/);
  assert.equal(stub.mock.callCount(), 1);
});
test('thumbnail provider sends only the explicit prompt and bounds returned image bytes', async t => {
  t.mock.method(globalThis, 'fetch', async (url: URL) => {
    assert.equal(url.origin, 'https://image.pollinations.ai');
    assert.equal(decodeURIComponent(url.pathname), '/prompt/A green robot');
    assert.equal(url.searchParams.get('width'), '768');
    return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0x00]), { headers: { 'Content-Type': 'image/jpeg' } });
  });
  const output = await generateThumbnail('A green robot');
  assert.equal(parseImageArtifact(output.image)?.mimeType, 'image/jpeg');
  assert.deepEqual(output.fills, []);
  assert.throws(() => parseImageArtifact({ mimeType: 'image/svg+xml', fileName: 'unsafe.svg', base64: 'PHN2Zz4=' }));
  assert.throws(() => parseImageArtifact({ mimeType: 'image/png', fileName: '../image.png', base64: 'AA==' }));
});
