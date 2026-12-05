import { createServer } from 'node:http';
import { parsePageContext } from '../../packages/contracts/page.js';
import { imageBrief } from '../../packages/contracts/image.js';
import { fillForm } from './form.js';
import { pageNotes } from './notes.js';
import { generateThumbnail } from './thumbnail.js';
import { modelStatus } from './ollama.js';
import { hederaChallenge } from '../../sponsors/hedera.js';

const handlers = { form: fillForm, notes: pageNotes, thumbnail: generateThumbnail };
createServer(async (req, res) => {
  const reply = (status: number, data: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  };
  try {
    if (req.headers.host !== '127.0.0.1:4175') return reply(403, { error: 'Unexpected host.' });
    if (req.method === 'GET' && req.url === '/health') return reply(200, {
      service: 'hirepros-local-agents', text: await modelStatus(),
      agents: ['form', 'notes', 'thumbnail'], imageProvider: 'Pollinations Classic (free, rate-limited)'
    });
    const skill = req.url?.split('/')[2];
    const quoting = req.url === `/agents/${skill}/quote`;
    if (req.method !== 'POST' || !skill || !Object.hasOwn(handlers, skill) || (!quoting && req.url !== `/agents/${skill}`)) {
      return reply(404, { error: 'Agent not found.' });
    }
    if (req.headers.origin || req.headers['content-type'] !== 'application/json') return reply(403, { error: 'Use the HirePros registry.' });
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > (quoting ? 65536 : skill === 'thumbnail' ? 500000 : 180000)) return reply(413, { error: 'Task too large.' });
      chunks.push(chunk);
    }
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (quoting && input.skill !== skill) { res.writeHead(204); return res.end(); }
    if (typeof input.task !== 'string' || !input.task.trim() || input.task.length > 4000 || input.skill !== skill) {
      return reply(400, { error: 'Supply a task and matching agent skill.' });
    }
    if (skill === 'notes' && (process.env.HEDERA_NOTES_TINYBARS || process.env.HEDERA_NOTES_PAY_TO || process.env.HEDERA_NOTES_URL)) {
      const challenge = await hederaChallenge(process.env.HEDERA_NOTES_URL || '', process.env.HEDERA_NOTES_PAY_TO || '', process.env.HEDERA_NOTES_TINYBARS || '');
      res.setHeader('Payment-Required', challenge);
      return reply(402, { error: 'Testnet quote only. Settlement is not enabled; no work was executed.' });
    }
    if (quoting) {
      if (skill === 'thumbnail' && input.task.length + (input.image?.changes?.length || 0) > 1500) {
        res.writeHead(204); return res.end();
      }
      res.setHeader('HirePros-Price', '0'); return reply(200, { amount: '0' });
    }
    const page = parsePageContext(input.page);
    const output = skill === 'thumbnail' ? await generateThumbnail(input.task, imageBrief(input.image))
      : skill === 'form' ? await fillForm(input.task, page, input.sourceText) : await pageNotes(input.task, page);
    reply(200, output);
  } catch (error) {
    reply(503, { error: error instanceof Error && error.message.length < 180 ? error.message : 'Agent failed. Check the local agent log.' });
  }
}).listen(4175, '127.0.0.1', () => console.log('Local agents: http://127.0.0.1:4175 — form, notes, thumbnail'));
