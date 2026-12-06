import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createReadStream, mkdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { parseAbi, isAddress, isAddressEqual, getAddress, keccak256, stringToBytes, zeroAddress, type Address } from 'viem';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { classify, isSkill, localSkill, offersSkill, rankedAgents, score, selectAgent, type Candidate, type HealthCheck } from '../../packages/contracts/tasks.js';
import { parsePageContext } from '../../packages/contracts/page.js';
import { imageBrief } from '../../packages/contracts/image.js';
import { documentInfo, maxDocumentBytes } from '../../packages/contracts/document.js';
import { extractDocument } from './document.js';
import { discoverAgents, resolveAgent, sepoliaClient, taskAgent } from '../../sponsors/ensv2.js';
import { openRegistryDb, PgDirectory } from './postgres.js';
import { chainListings, reviewReceipts } from './ratings.js';
import { dispatch, probeAgent, requestQuote } from './dispatch.js';
import { hederaPriceDisplay, hederaRequirementValid, hederaAudit, hederaAuditTopicConfigured } from '../../sponsors/hedera.js';

const port = Number(process.env.PORT || 4173);
const origin = new URL(process.env.PUBLIC_ORIGIN || `http://127.0.0.1:${port}`);
const localOperator = origin.hostname === '127.0.0.1' && (process.env.HOST || '127.0.0.1') === '127.0.0.1';
const hostedFleet = {
  name: 'hirepro.eth', registry: '0xCB7aB64124ab05c145D143918FC99030136A8756', registryDeployBlock: '12280370',
};
const demo = process.argv.includes('--demo');
const localAgents = demo && process.argv.includes('--local-agents');
mkdirSync('.data', { recursive: true });
async function sandbox() {
  if (!localOperator) throw Error('Sandbox is local only. Remove --demo to start the hosted registry.');
  const {DatabaseSync} = await import('node:sqlite');
  const {Directory} = await import('./directory.js');
  return new Directory(new DatabaseSync(process.env.DB_PATH || `.data/${localAgents ? 'local-agents' : 'sandbox'}.sqlite`), true, localAgents);
}
const liveDirectory = demo ? undefined : new PgDirectory(await openRegistryDb());
const directory = liveDirectory ?? await sandbox();
const reviews = reviewReceipts(liveDirectory, demo ? undefined : process.env.HIREPROS_RATINGS_ATTESTOR_KEY);
const webDir = resolve('landing/out');
const assetsDir = resolve(webDir, '_next/static');
const pages = new Map([['/', 'index.html'], ['/dashboard', 'dashboard.html'], ['/privacy', 'privacy.html']]);
const mimeTypes: Record<string, string> = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
};
const live = async (name: unknown) => taskAgent(await resolveAgent(name));
const bidKey = randomBytes(32);
const rateSecret = process.env.HIREPROS_RATINGS_ATTESTOR_KEY || process.env.DATABASE_URL
  ? createHash('sha256').update(String(process.env.HIREPROS_RATINGS_ATTESTOR_KEY || process.env.DATABASE_URL)).digest()
  : bidKey;
const issueRateToken = (ownerId: string, runId: string) =>
  `${ownerId}.${createHmac('sha256', rateSecret).update(`${ownerId}:${runId}`).digest('hex')}`;
function verifyRateToken(token: string, runId: string): string | undefined {
  const dot = token.indexOf('.');
  if (dot <= 0) return undefined;
  const runOwner = token.slice(0, dot), mac = token.slice(dot + 1);
  if (!/^[a-f0-9-]{36}$/.test(runOwner) || !/^[a-f0-9]{64}$/.test(mac)) return undefined;
  const expected = createHmac('sha256', rateSecret).update(`${runOwner}:${runId}`).digest();
  const actual = Buffer.from(mac, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected) ? runOwner : undefined;
}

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
    const pageFile = pages.get(path.replace(/\/$/, '') || '/');
    if ((req.method === 'GET' || req.method === 'HEAD') && pageFile) {
      const html = readFileSync(resolve(webDir, pageFile));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY' });
      return res.end(req.method === 'HEAD' ? undefined : html);
    }
    if ((req.method === 'GET' || req.method === 'HEAD') && path.startsWith('/_next/static/')) {
      const file = resolve(assetsDir, decodeURIComponent(path.slice('/_next/static/'.length)));
      const type = mimeTypes[extname(file)];
      if (file.startsWith(assetsDir + sep) && type && statSync(file, { throwIfNoEntry: false })?.isFile()) {
        res.writeHead(200, { 'Content-Type': type,
          'Cache-Control': 'public, max-age=31536000, immutable', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' });
        if (req.method === 'HEAD') return res.end();
        return createReadStream(file).on('error', () => res.destroy()).pipe(res);
      }
    }
    if (path === '/api/ratings-config' && req.method === 'GET') return reply(200, {signingEnabled:reviews.enabled});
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
    const listings = async () => demo ? directory.list(owner!) : chainListings(await directory.list(owner!));
    if (path === '/api/dashboard' && req.method === 'GET') return reply(200, { demo, localAgents, agents: await listings() });
    if (path === '/api/parent-config' && req.method === 'GET') {
      // The operator's ENSv2 parent configuration, written by scripts/ens-setup.ts.
      // The mint UI needs the parent name and its UserRegistry address; nothing secret here.
      try {
        const config = localOperator ? JSON.parse(readFileSync('.data/ens-parent.json', 'utf8')) : hostedFleet;
        if (typeof config?.name !== 'string' || typeof config?.registry !== 'string') throw Error('bad config');
        return reply(200, { name: config.name, registry: config.registry, resolverImpl: '0x115eb53f0c60696633855f90b138178fb40b2b2c',
          verifiableFactory: '0xda70306c98e97ece36f997a21368e53298572991', registryDeployBlock: config.registryDeployBlock ?? null });
      } catch {
        return reply(200, { name: null });
      }
    }
    if (path === '/api/parent-config' && req.method === 'POST') {
      if (!localOperator || req.headers.origin !== origin.origin || req.headers['content-type'] !== 'application/json') {
        return reply(403, { error: 'Parent setup is local-only. The hosted fleet is read-only.' });
      }
      // Browser-provisioned parent setup (ParentSetup.tsx): the operator signs every
      // transaction in their own wallet, then hands the result here. Nothing is trusted —
      // both the subregistry pointer and ownership are re-verified onchain before the
      // configuration is written, so a forged POST cannot redirect the mint flow.
      try {
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 4096) return reply(413, { error: 'Request too large.' });
          chunks.push(chunk as Buffer);
        }
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        const label = String(body.label ?? '');
        const registry = String(body.registry ?? '') as Address;
        if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) throw Error('Invalid label.');
        if (!isAddress(registry)) throw Error('Invalid registry address.');
        const client = await sepoliaClient();
        const parentAbi = parseAbi([
          'function getSubregistry(string label) view returns (address)',
          'function getState(uint256 anyId) view returns ((uint8 status, uint64 expiry, address latestOwner, uint256 tokenId, uint256 resource))',
        ]);
        const ethRegistry = getAddress('0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4');
        const [pointer, state] = await Promise.all([
          client.readContract({ address: ethRegistry, abi: parentAbi, functionName: 'getSubregistry', args: [label] }),
          client.readContract({ address: ethRegistry, abi: parentAbi, functionName: 'getState', args: [BigInt(keccak256(stringToBytes(label)))] }),
        ]);
        if (!isAddressEqual(pointer, registry)) throw Error('Onchain subregistry pointer does not match the claimed registry.');
        if (state.status !== 2) throw Error(`${label}.eth is not registered on ENSv2 Sepolia.`);
        const owner = String(body.owner ?? '');
        if (!isAddress(owner) || !isAddressEqual(state.latestOwner, owner as Address)) throw Error('Claimed owner does not match the onchain owner.');
        mkdirSync('.data', { recursive: true });
        const config = { name: `${label}.eth`, registry, resolver: zeroAddress,
          registryDeployBlock: String(body.registryDeployBlock ?? '0'), tokenId: state.tokenId.toString(),
          owner, configuredAt: new Date().toISOString() };
        writeFileSync('.data/ens-parent.json', JSON.stringify(config, null, 2) + '\n', { mode: 0o600 });
        return reply(200, { ok: true, name: config.name });
      } catch (error) {
        return reply(400, { error: error instanceof Error ? error.message.slice(0, 300) : 'Invalid parent configuration.' });
      }
    }
    if (path === '/api/analytics' && req.method === 'GET') {
      const agents = await listings();
      const ledger = await directory.listLedger();
      return reply(200, {
        demo,
        localAgents,
        agents,
        recentRuns: await directory.recentRuns(),
        ledger,
        manualLedgerEnabled: localOperator,
        readiness: {
          ensRpcConfigured: Boolean(process.env.SEPOLIA_RPC_URL),
          paidMakersCount: agents.filter(a => Boolean(a.payTo)).length,
          hasRevenueTx: ledger.some(e => e.direction === 'revenue' && Boolean(e.txId)),
          hasCostTx: ledger.some(e => e.direction === 'cost' && Boolean(e.txId)),
          facilitatorUrl: 'https://x402.org/facilitator',
          hcsTopic: hederaAuditTopicConfigured() ?? null,
        },
      });
    }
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
    if (path === '/api/review-receipt') {
      if (demo || typeof body.secret !== 'string' || !/^[0-9a-f]{64}$/.test(body.secret) || !isAddress(body.buyer))
        return reply(400,{error:'A completed job receipt and Sepolia wallet are required.'});
      return reply(200, await reviews.redeem(body.secret,getAddress(body.buyer)));
    }
    if (path === '/api/register') {
      if (Object.keys(body).join() !== 'name') return reply(400, { error: 'Submit only an ENS name.' });
      if (demo) return reply(409, { error: 'Sandbox is isolated. Use live mode to register an ENS name.' });
      const card = await live(body.name);
      await directory.save(card); await directory.manage(owner, card.name, true);
      return reply(201, card);
    }
    if (path === '/api/discover') {
      if (Object.keys(body).join() !== 'name') return reply(400, { error: 'Submit only an ENS parent name.' });
      if (demo) return reply(409, { error: 'Sandbox is isolated. Use live mode to discover ENS subnames.' });
      const fleet = await discoverAgents(body.name);
      for (const agent of fleet.agents) { await directory.save(agent); await directory.manage(owner, agent.name, true); }
      return reply(200, fleet);
    }
    const list = ['/api/route','/api/run','/api/ext/route','/api/ext/run'].includes(path) ? await listings() : await directory.list(owner);
    if (path === '/api/health-check') {
      const targets = list.slice(0, 24);
      const checks: HealthCheck[] = [];
      for (let i = 0; i < targets.length; i += 8) {
        const batch = await Promise.all(targets.slice(i, i + 8).map(async listing => {
          const start = Date.now();
          try { return await probeAgent(listing.demo ? listing : await live(listing.name)); }
          catch { return { name: listing.name, status: 'offline' as const, latencyMs: Date.now() - start, detail: 'Could not resolve current ENS records.' }; }
        }));
        checks.push(...batch);
      }
      let localRuntime: unknown = null;
      if (localAgents) {
        try {
          const r = await fetch('http://127.0.0.1:4175/health', { signal: AbortSignal.timeout(2000) });
          if (r.ok) localRuntime = await r.json();
        } catch { localRuntime = { reachable: false }; }
      }
      return reply(200, { checkedAt: Date.now(), checks, localRuntime });
    }
    if (path === '/api/ledger') {
      if (!localOperator) return reply(403, { error: 'Hosted ledger entries are recorded by the payment flow only.' });
      const direction = body.direction === 'revenue' || body.direction === 'cost' ? body.direction : undefined;
      const agentName = typeof body.agentName === 'string' ? body.agentName.trim() : '';
      const amountTinybars = typeof body.amountTinybars === 'string' ? body.amountTinybars.trim() : '';
      const counterparty = typeof body.counterparty === 'string' ? body.counterparty.trim() : '';
      const purpose = typeof body.purpose === 'string' ? body.purpose.trim() : '';
      const txId = typeof body.txId === 'string' ? body.txId.trim() : '';
      if (!direction || !agentName || agentName.length > 255 || !/^[1-9]\d{0,18}$/.test(amountTinybars)
        || !counterparty || counterparty.length > 128 || !purpose || purpose.length > 200
        || (!/^0\.0\.[1-9]\d*@\d+\.\d+$/.test(txId) && !/^0x[0-9a-fA-F]{64}$/.test(txId))) {
        return reply(400, { error: 'Provide valid direction, agent, positive tinybars, counterparty, purpose, and Hedera transaction ID.' });
      }
      const entry = await directory.addLedgerEntry({ direction, agentName, amountTinybars, counterparty, purpose, txId });
      return entry ? reply(201, entry) : reply(409, {error:'Transaction already recorded.'});
    }
    if (path === '/api/manage') {
      if (!list.some(a => a.name === body.name) || typeof body.enabled !== 'boolean') return reply(400, { error: 'Unknown listing.' });
      await directory.manage(owner, body.name, body.enabled);
      return reply(200, { ok: true });
    }
    if (path === '/api/rate') {
      if (!demo) return reply(409,{error:'Use your completed-job receipt to publish a Sepolia review.'});
      if (typeof body.id !== 'string' || !['accept','reject'].includes(body.verdict) || !await directory.rate(owner, body.id, body.verdict)) {
        return reply(409, { error: 'Feedback not available for this job.' });
      }
      return reply(200, { ok: true });
    }
    if (path === '/api/ext/rate') {
      // A verdict on the requester's run is separate from the public Sepolia rating.
      if (typeof body.id !== 'string' || !['accept', 'reject'].includes(body.verdict)) {
        return reply(400, { error: 'Feedback not available for this job.' });
      }
      const runOwner = (typeof body.rateToken === 'string' && verifyRateToken(body.rateToken, body.id)) || owner;
      if (!await directory.rate(runOwner, body.id, body.verdict)) {
        return reply(409, { error: 'Feedback already recorded or job expired.' });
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
        const failures: string[] = [];
        for (let i = 0; i < enabled.length; i += 8) {
          await Promise.all(enabled.slice(i, i + 8).map(async listing => {
            let maker;
            try { maker = listing.demo ? listing : await live(listing.name); }
            catch { failures.push(`${listing.name}: could not resolve current ENS records`); return; }
            if (!offersSkill(maker, skill)) { failures.push(`${maker.name}: does not offer ${skill}`); return; }
            const bid = await requestQuote(maker, JSON.stringify({ maker: maker.name, ...JSON.parse(brief) }));
            if ('error' in bid) { failures.push(`${maker.name}: ${bid.error}`); return; }
            const expiry = Date.now() + 300000;
            candidates.push({ name: maker.name, endpoint: maker.endpoint, skill, accepted: listing.accepted,
              rejected: listing.rejected, ratingSource:listing.ratingSource, score: score(listing), quote: bid.quote,
              ...(bid.requirements ? { paymentRequirements: bid.requirements as Candidate['paymentRequirements'] } : {}),
              ticket: `${expiry}.${sign(maker.name, maker.endpoint, expiry, bid.quote, maker.payTo)}` });
          }));
        }
        candidates.sort((a,b) => b.score - a.score || a.name.localeCompare(b.name));
        if (!candidates.length) return reply(409, { error: `No eligible bids for ${skill} from ${enabled.length} enabled makers. ${failures.length ? failures.sort().slice(0, 3).join('; ') : 'Enable a maker in the dashboard.'}` });
        return reply(200, { ...candidates[0], candidates, invited: enabled.length });
      }
      const chosen = matches.find(agent => agent.name === body.name);
      if (!chosen) return reply(409, { error: 'Selected agent is no longer available. Preview again.' });
      const current = chosen.demo ? chosen : await live(chosen.name);
      await directory.save(current);
      if (!offersSkill(current, skill)) return reply(409, { error: 'Maker capability changed. Preview again.' });
      if (body.name !== current.name || body.endpoint !== current.endpoint) {
        return reply(409, { error: 'Route changed. Preview the new destination before continuing.' });
      }
      const expiry = Number(typeof body.ticket === 'string' && body.ticket.split('.')[0]);
      if (typeof body.quote !== 'string' || expiry <= Date.now() || body.ticket !== `${expiry}.${sign(current.name, current.endpoint, expiry, body.quote, current.payTo)}`)
        return reply(409, { error: 'Bid expired or brief changed. Request fresh quotes.' });
      // Paid bids need the buyer wallet's x402 payload. The registry re-derives the
      // display price from the payload's accepted requirement and demands it match the
      // ticketed quote exactly, so a tampered payment can never bind a different price.
      let payment: Record<string, unknown> | undefined;
      if (body.quote !== 'Free / request') {
        const accepted = (body.payment as { accepted?: unknown } | undefined)?.accepted;
        if (!current.payTo || !hederaRequirementValid(accepted, current.payTo)
          || hederaPriceDisplay((accepted as { amount: string }).amount, current.payTo) !== body.quote) {
          return reply(402, { error: 'This bid requires a matching testnet payment. Nothing was sent or settled.' });
        }
        payment = body.payment as Record<string, unknown>;
      }
      const sourceText = doc ? await extractDocument(doc, body.documentData) : undefined;
      const started = Date.now();
      const output = await dispatch(current, body.task, page, image, sourceText, payment,
        doc ? { format: doc.format, bytes: doc.bytes } : undefined, skill);
      const id = await directory.record(owner, current.name, { channel: 'extension', quote: body.quote, latencyMs: Date.now() - started });
      if (payment && output.payment) {
        const entry = await directory.addLedgerEntry({ direction: 'revenue', agentName: current.name, amountTinybars: output.payment.amount ?? '0',
          counterparty: output.payment.payer || 'unknown payer', purpose: `Paid ${skill} run via extension`, txId: output.payment.transaction });
        if (entry) void hederaAudit({ jobId: id, direction: 'revenue', amountTinybars: output.payment.amount ?? '0',
          counterparty: output.payment.payer || 'unknown', txId: output.payment.transaction });
      }
      if (payment && output.inputCost) {
        const entry = await directory.addLedgerEntry({ direction: 'cost', agentName: current.name, amountTinybars: output.inputCost.amount,
          counterparty: output.inputCost.supplier, purpose: `Input supplier payment for ${skill} run`, txId: output.inputCost.txId });
        if (entry) void hederaAudit({ jobId: id, direction: 'cost', amountTinybars: output.inputCost.amount,
          counterparty: output.inputCost.supplier, txId: output.inputCost.txId });
      }
      return reply(200, { ...output, id, rateToken: issueRateToken(owner, id), reviewSecret:await reviews.issue(id,current.name), name: current.name, skill, accepted: chosen.accepted, rejected: chosen.rejected, score: score(chosen) });
    }
    if (!['/api/route', '/api/run'].includes(path)) return reply(404, { error: 'Not found.' });
    if (typeof body.task !== 'string' || !body.task.trim() || body.task.length > 4000) return reply(400, { error: 'Enter a task (1-4000 characters).' });
    let skill = body.skill === 'auto' ? classify(body.task) : body.skill;
    if (!isSkill(skill)) return reply(400, { error: 'Unknown capability.' });
    if (localAgents) skill = localSkill(skill);
    const best = selectAgent(list, skill);
    if (!best) return reply(404, { error: `No enabled ${skill} agent. Register or enable a matching maker.` });
    const current = best.demo ? best : await live(best.name);
    await directory.save(current);
    if (!offersSkill(current, skill)) return reply(409, { error: 'Maker capability changed. Preview again.' });
    if (path === '/api/route') return reply(200, { ...current, accepted: best.accepted, rejected: best.rejected, ratingSource:best.ratingSource });
    if (body.name !== current.name || body.endpoint !== current.endpoint) {
      return reply(409, { error: 'Route changed. Preview the new destination before continuing.' });
    }
    const started = Date.now();
    const output = await dispatch(current, body.task, undefined, undefined, undefined, undefined, undefined, skill);
    const id = await directory.record(owner, current.name, { channel: 'console', latencyMs: Date.now() - started });
    return reply(200, { ...output, id, reviewSecret:await reviews.issue(id,current.name) });
  } catch (e) {
    const safe = e instanceof Error && e.constructor === Error && !e.cause && e.message.length < 120;
    reply(400, { error: safe ? e.message : 'Request failed. Check the maker endpoint and ENS configuration.' });
  }
}).listen(port, process.env.HOST || '127.0.0.1', () => console.log(`HirePros ${localAgents ? 'local AI agents' : demo ? 'sandbox' : 'Sepolia'}: ${origin.origin}`));
