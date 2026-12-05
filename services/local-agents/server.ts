import { createServer } from 'node:http';
import { parsePageContext } from '../../packages/contracts/page.js';
import { fillForm } from './form.js';
import { pageNotes } from './notes.js';
import { generateThumbnail } from './thumbnail.js';
import { modelStatus } from './ollama.js';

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
    if (req.method !== 'POST' || !skill || !Object.hasOwn(handlers, skill) || req.url !== `/agents/${skill}`) {
      return reply(404, { error: 'Agent not found.' });
    }
    if (req.headers.origin || req.headers['content-type'] !== 'application/json') return reply(403, { error: 'Use the HirePros registry.' });
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (Buffer.byteLength(body) > 65536) return reply(413, { error: 'Task too large.' });
    }
    const input = JSON.parse(body);
    if (typeof input.task !== 'string' || !input.task.trim() || input.task.length > 4000 || input.skill !== skill) {
      return reply(400, { error: 'Supply a task and matching agent skill.' });
    }
    const page = parsePageContext(input.page);
    const output = await handlers[skill as keyof typeof handlers](input.task, page);
    reply(200, output);
  } catch (error) {
    reply(503, { error: error instanceof Error && error.message.length < 180 ? error.message : 'Agent failed. Check the local agent log.' });
  }
}).listen(4175, '127.0.0.1', () => console.log('Local agents: http://127.0.0.1:4175 — form, notes, thumbnail'));
