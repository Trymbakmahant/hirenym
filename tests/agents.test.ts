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
test('missing model and free image quota errors remain actionable', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: 'missing model' }, { status: 404 }));
  await assert.rejects(() => fillForm('Write a title', page), /ollama pull/);
  t.mock.restoreAll();
  let count = 0;
  t.mock.method(globalThis, 'fetch', async () => { count++; return Response.json({ error: 'limit' }, { status: 402 }); });
  await assert.rejects(() => generateThumbnail('A green robot'), /No payment was made/);
  assert.equal(count, 1);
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
