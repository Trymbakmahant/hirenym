import { createServer } from 'node:http';
import { parsePageContext } from '../../packages/contracts/page.js';
import { imageBrief } from '../../packages/contracts/image.js';
import type { TaskResult } from '../../packages/contracts/tasks.js';
import type { PageContext } from '../../packages/contracts/page.js';
import { fillForm } from './form.js';
import { pageNotes } from './notes.js';
import { generateThumbnail } from './thumbnail.js';
import { modelStatus } from './ollama.js';
import { hederaChallenge, hederaSettlementHeader, decodeHederaPayment, verifyHederaPayment, settleHederaPayment } from '../../sponsors/hedera.js';

type Run = (task: string, page: PageContext | undefined, input: { sourceText?: string; image?: unknown }) => Promise<TaskResult>;

// Several named agents share one local model. The three notes agents compete in the
// same skill with different care levels, so requester ratings move their scores apart.
const agents: Record<string, { skill: 'form' | 'notes' | 'thumbnail'; run: Run }> = {
  'form': { skill: 'form', run: (task, page, input) => fillForm(task, page, input.sourceText) },
  'notes': { skill: 'notes', run: (task, page) => pageNotes(task, page, 'alpha') },
  'notes-alpha': { skill: 'notes', run: (task, page) => pageNotes(task, page, 'alpha') },
  'notes-beta': { skill: 'notes', run: (task, page) => pageNotes(task, page, 'beta') },
  'notes-gamma': { skill: 'notes', run: (task, page) => pageNotes(task, page, 'gamma') },
  'thumbnail': { skill: 'thumbnail', run: (task, _page, input) => generateThumbnail(task, imageBrief(input.image)) },
};

createServer(async (req, res) => {
  const reply = (status: number, data: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  };
  try {
    if (req.headers.host !== '127.0.0.1:4175') return reply(403, { error: 'Unexpected host.' });
    if (req.method === 'GET' && req.url === '/health') return reply(200, {
      service: 'hirepros-local-agents', text: await modelStatus(),
      agents: Object.keys(agents), imageProvider: 'Pollinations Classic (free, rate-limited)'
    });
    const name = req.url?.split('/')[2] || '';
    const agent = agents[name];
    const quoting = req.url === `/agents/${name}/quote`;
    if (req.method !== 'POST' || !agent || (!quoting && req.url !== `/agents/${name}`)) {
      return reply(404, { error: 'Agent not found.' });
    }
    if (req.headers.origin || req.headers['content-type'] !== 'application/json') return reply(403, { error: 'Use the HirePros registry.' });
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > (quoting ? 65536 : agent.skill === 'thumbnail' ? 500000 : 180000)) return reply(413, { error: 'Task too large.' });
      chunks.push(chunk);
    }
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (quoting && input.skill !== agent.skill) { res.writeHead(204); return res.end(); }
    if (typeof input.task !== 'string' || !input.task.trim() || input.task.length > 4000 || input.skill !== agent.skill) {
      return reply(400, { error: 'Supply a task and matching agent skill.' });
    }
    const paid = agent.skill === 'notes' && (process.env.HEDERA_NOTES_TINYBARS || process.env.HEDERA_NOTES_PAY_TO || process.env.HEDERA_NOTES_URL);
    if (paid) {
      // Every unpaid contact is an exact-price x402 challenge. A run carrying a real
      // PAYMENT-SIGNATURE is verified, executed, then settled on Hedera testnet.
      const signature = req.headers['payment-signature'];
      const challengeBase = process.env.HEDERA_NOTES_URL || '';
      const challengeEndpoint = challengeBase.includes('/agents/') ? challengeBase.replace(/\/agents\/[^/]+$/, `/agents/${name}`) : challengeBase;
      if (quoting || !signature) {
        const challenge = await hederaChallenge(challengeEndpoint, process.env.HEDERA_NOTES_PAY_TO || '', process.env.HEDERA_NOTES_TINYBARS || '');
        res.setHeader('Payment-Required', challenge);
        return reply(402, { error: 'Payment required.' });
      }
      // Each competing notes agent must quote for its own endpoint, or the router
      // rejects the resource mismatch. Path-style deployments substitute the name.
      const configured = process.env.HEDERA_NOTES_URL || '';
      const endpoint = configured.includes('/agents/') ? configured.replace(/\/agents\/[^/]+$/, `/agents/${name}`) : configured;
      const payTo = process.env.HEDERA_NOTES_PAY_TO || '';
      const amount = process.env.HEDERA_NOTES_TINYBARS || '';
      const authorization = decodeHederaPayment(signature);
      await verifyHederaPayment(authorization, endpoint, payTo, amount);
      const page = parsePageContext(input.page);
      const output = await agent.run(input.task, page, input);
      const settlement = await settleHederaPayment(authorization, endpoint, payTo, amount);
      res.setHeader('Payment-Response', hederaSettlementHeader(settlement));
      return reply(200, output);
    }
    if (quoting) {
      if (agent.skill === 'thumbnail' && input.task.length + (input.image?.changes?.length || 0) > 1500) {
        res.writeHead(204); return res.end();
      }
      res.setHeader('HirePros-Price', '0'); return reply(200, { amount: '0' });
    }
    const page = parsePageContext(input.page);
    const output = await agent.run(input.task, page, input);
    reply(200, output);
  } catch (error) {
    reply(503, { error: error instanceof Error && error.message.length < 180 ? error.message : 'Agent failed. Check the local agent log.' });
  }
}).listen(4175, '127.0.0.1', () => console.log(`Local agents: http://127.0.0.1:4175 — ${Object.keys(agents).join(', ')}`));
