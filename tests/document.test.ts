import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { extractDocument } from '../apps/registry/document.js';
import { documentInfo, maxDocumentBytes } from '../packages/contracts/document.js';

test('form source verifies quoted bytes, refuses binary Markdown and mislabelled PDFs', async () => {
  const bytes = Buffer.from('Title: Copper Heron');
  const info = documentInfo({ format: 'md', bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') })!;
  assert.equal(await extractDocument(info, bytes.toString('base64')), bytes.toString());
  const changed = Buffer.alloc(bytes.length, 0);
  await assert.rejects(extractDocument(info, changed.toString('base64')), /changed/);
  await assert.rejects(extractDocument({ ...info, sha256: createHash('sha256').update(changed).digest('hex') }, changed.toString('base64')), /Markdown/);
  await assert.rejects(extractDocument({ ...info, format: 'pdf' }, bytes.toString('base64')), /not a PDF/);
  assert.throws(() => documentInfo({ ...info, bytes: maxDocumentBytes + 1 }));
});
