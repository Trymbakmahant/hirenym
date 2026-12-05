import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { classify, isSkill, localSkill, rankedAgents, score, selectAgent, type Candidate } from '../../packages/contracts/tasks.js';
import { parsePageContext } from '../../packages/contracts/page.js';
import { imageBrief } from '../../packages/contracts/image.js';
import { documentInfo, maxDocumentBytes } from '../../packages/contracts/document.js';
import { extractDocument } from './document.js';
import { resolveAgent, taskAgent } from '../../sponsors/ensv2.js';
import { Directory } from './directory.js';
import { dispatch, requestQuote } from './dispatch.js';

const port = Number(process.env.PORT || 4173);
const origin = new URL(process.env.PUBLIC_ORIGIN || `http://127.0.0.1:${port}`);
const demo = process.argv.includes('--demo');
const localAgents = demo && process.argv.includes('--local-agents');
mkdirSync('.data', { recursive: true });
const directory = new Directory(new DatabaseSync(process.env.DB_PATH || `.data/${localAgents ? 'local-agents' : demo ? 'sandbox' : 'sepolia'}.sqlite`), demo, localAgents);
const assets = new Map<string, { bytes: Buffer; type: string }>();
for (const [path, file, type] of [
  ['/', 'landing.html', 'text/html'], ['/dashboard', 'dashboard.html', 'text/html'],
  ['/style.css', 'style.css', 'text/css'], ['/console.css','console.css','text/css'], ['/dashboard.js', 'dashboard.js', 'text/javascript']
]) assets.set(path, { bytes: readFileSync(new URL(file, import.meta.url)), type });
const live = async (name: unknown) => taskAgent(await resolveAgent(name));
const bidKey = randomBytes(32);

createServer(async (req, res) => {
  function reply(status: number, body: unknown) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
    if (urlPath?.startsWith('/api/ext/')) headers['Access-Control-Allow-Origin'] = '*';
    res.writeHead(status, headers);
    res.end(JSON.stringify(body));
  }
  let urlPath: string | undefined;
  try {
    if (req.headers.host !== origin.host) return reply(403, { error: 'Unexpected host.' });
    const path = new URL(req.url || '/', origin).pathname;
    urlPath = path;
    const asset = assets.get(path);
    if (req.method === 'GET' && asset) {
      res.writeHead(200, { 'Content-Type': `${asset.type}; charset=utf-8`,
        'Cache-Control': 'no-cache', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options':'DENY' });
      return res.end(asset.bytes);
    }
    let owner = req.headers.cookie?.match(/(?:^|; )hn=([a-f0-9-]{36})(?:;|$)/)?.[1];
    if (!owner) {
      owner = randomUUID();
      res.setHeader('Set-Cookie', `hn=${owner}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${origin.protocol === 'https:' ? '; Secure' : ''}`);
    }
    const ext = path.startsWith('/api/ext/');
    if (req.method === 'OPTIONS' && ext) {
      res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type' });
      return res.end();
    }
    if (path === '/api/dashboard' && req.method === 'GET') return reply(200, { demo, localAgents, agents: directory.list(owner) });
    if (req.method !== 'POST' || !path.startsWith('/api/')) return reply(404, { error: 'Not found.' });
    if (req.headers['content-type'] !== 'application/json' || (!ext && req.headers.origin !== origin.origin)) {
      return reply(403, { error: 'Use the HirePros dashboard.' });
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      const imageRequest = path === '/api/ext/route' || path === '/api/ext/run';
      const limit = path === '/api/ext/run' ? 4 * Math.ceil(maxDocumentBytes / 3) + 160000 : imageRequest ? 500000 : 65536;
      if (size > limit) return reply(413, { error: 'Request too large.' });
      chunks.push(chunk);
    }
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (path === '/api/register') {
      if (Object.keys(body).join() !== 'name') return reply(400, { error: 'Submit only an ENS name.' });
      if (demo) return reply(409, { error: 'Sandbox is isolated. Use live mode to register an ENS name.' });
      const card = await live(body.name);
      directory.save(card); directory.manage(owner, card.name, true);
      return reply(201, card);
    }
    const list = directory.list(owner);
    if (path === '/api/manage') {
      if (!list.some(a => a.name === body.name) || typeof body.enabled !== 'boolean') return reply(400, { error: 'Unknown listing.' });
      directory.manage(owner, body.name, body.enabled);
      return reply(200, { ok: true });
    }
    if (path === '/api/rate') {
      if (typeof body.id !== 'string' || !['accept','reject'].includes(body.verdict) || !directory.rate(owner, body.id, body.verdict)) {
        return reply(409, { error: 'Feedback not available for this job.' });
      }
      return reply(200, { ok: true });
    }
    if (path === '/api/ext/rate') {
      if (typeof body.id !== 'string' || !['accept','reject'].includes(body.verdict) || !directory.rate(owner, body.id, body.verdict)) {
        return reply(409, { error: 'Feedback not available for this job.' });
      }
      return reply(200, { ok: true });
    }
    if (['/api/ext/route', '/api/ext/run'].includes(path)) {
      if (typeof body.task !== 'string' || !body.task.trim() || body.task.length > 4000) return reply(400, { error: 'Enter a task (1-4000 characters).' });
      const page = parsePageContext(body.page);
      let skill = body.skill === 'auto' || body.skill === undefined ? classify(body.task, page) : body.skill;
      if (!isSkill(skill)) return reply(400, { error: 'Unknown capability.' });
      if (localAgents) skill = localSkill(skill);
      const image = imageBrief(body.image);
      const doc = documentInfo(body.document);
      if (doc && skill !== 'form') return reply(400, { error: 'Choose Form filling to attach a document.' });
      if (body.documentData !== undefined && (!doc || path !== '/api/ext/run')) return reply(400, { error: 'Send document contents only on Run.' });
      if (image && skill !== 'thumbnail') return reply(400, { error: 'Image settings require a thumbnail task.' });
      const brief = JSON.stringify({ task: body.task, skill, fieldCount: page?.fields.length ?? 0,
        document: doc && { format: doc.format, bytes: doc.bytes },
        image: image && { ratio: image.ratio, changes: image.changes, hasReference: !!image.reference } });
      const fingerprint = createHash('sha256').update(brief).update(image?.reference?.base64 || '').update(doc?.sha256 || '').digest('hex');
      const sign = (name: string, endpoint: string, expiry: number, quote: string, payTo?: string) => createHmac('sha256', bidKey)
        .update(JSON.stringify([owner, fingerprint, name, endpoint, expiry, quote, payTo])).digest('hex');
      const matches = rankedAgents(list, skill);
      if (path === '/api/ext/route') {
        const enabled = list.filter(agent => agent.enabled);
        const candidates: Candidate[] = [];
        for (let i = 0; i < enabled.length; i += 8) {
          await Promise.allSettled(enabled.slice(i, i + 8).map(async listing => {
            const maker = listing.demo ? listing : await live(listing.name);
            const quote = await requestQuote(maker, JSON.stringify({ maker: maker.name, ...JSON.parse(brief) }));
            if (!quote || maker.skill !== skill) return;
            const expiry = Date.now() + 300000;
            candidates.push({ name: maker.name, endpoint: maker.endpoint, skill: maker.skill, accepted: listing.accepted,
              rejected: listing.rejected, score: score(listing), quote, ticket: `${expiry}.${sign(maker.name, maker.endpoint, expiry, quote, maker.payTo)}` });
          }));
        }
        candidates.sort((a,b) => b.score - a.score || a.name.localeCompare(b.name));
        if (!candidates.length) return reply(409, { error: `No eligible bids for ${skill} from ${enabled.length} enabled makers. Try again or change the brief.` });
        return reply(200, { ...candidates[0], candidates, invited: enabled.length });
      }
      const chosen = matches.find(agent => agent.name === body.name);
      if (!chosen) return reply(409, { error: 'Selected agent is no longer available. Preview again.' });
      const current = chosen.demo ? chosen : await live(chosen.name);
      directory.save(current);
      if (current.skill !== skill) return reply(409, { error: 'Maker capability changed. Preview again.' });
      if (body.name !== current.name || body.endpoint !== current.endpoint) {
        return reply(409, { error: 'Route changed. Preview the new destination before continuing.' });
      }
      const expiry = Number(typeof body.ticket === 'string' && body.ticket.split('.')[0]);
      if (typeof body.quote !== 'string' || expiry <= Date.now() || body.ticket !== `${expiry}.${sign(current.name, current.endpoint, expiry, body.quote, current.payTo)}`)
        return reply(409, { error: 'Bid expired or brief changed. Request fresh quotes.' });
      if (body.quote !== 'Free / request') return reply(402, { error: 'Paid quote only. Checkout is not enabled. No task or payment was sent.' });
      const sourceText = doc ? await extractDocument(doc, body.documentData) : undefined;
      const output = await dispatch(current, body.task, page, image, sourceText);
      return reply(200, { ...output, id: directory.record(owner, current.name), name: current.name, skill, accepted: chosen.accepted, rejected: chosen.rejected, score: score(chosen) });
    }
    if (!['/api/route', '/api/run'].includes(path)) return reply(404, { error: 'Not found.' });
    if (typeof body.task !== 'string' || !body.task.trim() || body.task.length > 4000) return reply(400, { error: 'Enter a task (1-4000 characters).' });
    let skill = body.skill === 'auto' ? classify(body.task) : body.skill;
    if (!isSkill(skill)) return reply(400, { error: 'Unknown capability.' });
    if (localAgents) skill = localSkill(skill);
    const best = selectAgent(list, skill);
    if (!best) return reply(404, { error: `No enabled ${skill} agent. Register or enable a matching maker.` });
    const current = best.demo ? best : await live(best.name);
    directory.save(current);
    if (current.skill !== skill) return reply(409, { error: 'Maker capability changed. Preview again.' });
    if (path === '/api/route') return reply(200, { ...current, accepted: best.accepted, rejected: best.rejected });
    if (body.name !== current.name || body.endpoint !== current.endpoint) {
      return reply(409, { error: 'Route changed. Preview the new destination before continuing.' });
    }
    const output = await dispatch(current, body.task);
    return reply(200, { ...output, id: directory.record(owner, current.name) });
  } catch (e) {
    const safe = e instanceof Error && e.constructor === Error && !e.cause && e.message.length < 120;
    reply(400, { error: safe ? e.message : 'Request failed. Check the maker endpoint and ENS configuration.' });
  }
}).listen(port, '127.0.0.1', () => console.log(`HirePros ${localAgents ? 'local AI agents' : demo ? 'sandbox' : 'Sepolia'}: ${origin.origin}`));
