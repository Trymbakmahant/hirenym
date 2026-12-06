import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import {
  decodePaymentRequiredHeader, encodePaymentRequiredHeader,
  decodePaymentSignatureHeader, encodePaymentResponseHeader,
  HTTPFacilitatorClient,
} from '@x402/core/http';
import { ExactHederaScheme } from '@x402/hedera/exact/server';
import { formResult } from './form.mjs';

const skills = ['research', 'notes', 'thumbnail', 'form'];
const ratios = new Map([['16:9', [768, 432]], ['9:16', [432, 768]], ['1:1', [640, 640]]]);
const network = 'hedera:testnet', asset = '0.0.0';
const facilitatorUrl = 'https://x402.org/facilitator';
const hederaAccount = v => typeof v === 'string' && /^0\.0\.[1-9]\d{0,18}$/.test(v);
const tinybars = v => typeof v === 'string' && /^[1-9]\d{0,18}$/.test(v) && BigInt(v) <= 9223372036854775807n;

// The facilitator's exact-hedera-testnet kind barely changes; cache it briefly so
// quote deadlines are not multiplied by discovery calls. Prefetched at startup.
let kindCache;
async function hederaKind() {
  if (kindCache && kindCache.expires > Date.now()) return kindCache.kind;
  const response = await fetch(`${facilitatorUrl}/supported`, { redirect: 'error', signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw Error('Hedera facilitator unavailable.');
  const data = await response.json();
  const kind = Array.isArray(data?.kinds) && data.kinds.find(k =>
    k?.x402Version === 2 && k.scheme === 'exact' && k.network === network);
  if (!hederaAccount(kind?.extra?.feePayer)) throw Error('Facilitator does not advertise exact Hedera testnet payments.');
  kindCache = { kind, expires: Date.now() + 300_000 };
  return kind;
}

async function requirements(endpoint, payTo, amount) {
  const kind = await hederaKind();
  return new ExactHederaScheme().enhancePaymentRequirements({
    scheme: 'exact', network, asset, amount, payTo, maxTimeoutSeconds: 120, extra: {}
  }, kind, []);
}

async function challenge(endpoint, payTo, amount) {
  return encodePaymentRequiredHeader({ x402Version: 2,
    resource: { url: endpoint, description: 'HirePros agent task', mimeType: 'application/json' },
    accepts: [await requirements(endpoint, payTo, amount)] });
}

function decodePayment(header) {
  if (typeof header !== 'string' || !header || header.length > 32768) throw Error('Payment required.');
  try { return decodePaymentSignatureHeader(header); } catch { throw Error('Malformed payment signature.'); }
}

function matchesQuote(payload, reqs) {
  const a = payload?.accepted;
  if (!a || a.scheme !== reqs.scheme || a.network !== reqs.network || a.asset !== reqs.asset
    || a.payTo !== reqs.payTo || a.amount !== reqs.amount) throw Error('Payment does not match the quoted requirement.');
}

async function verifyPayment(payload, endpoint, payTo, amount) {
  const reqs = await requirements(endpoint, payTo, amount);
  matchesQuote(payload, reqs);
  const v = await new HTTPFacilitatorClient({ url: facilitatorUrl }).verify(payload, reqs);
  if (!v.isValid) throw Error(`Payment rejected: ${v.invalidReason ?? 'invalid'}`);
}

async function settlePayment(payload, endpoint, payTo, amount) {
  const reqs = await requirements(endpoint, payTo, amount);
  matchesQuote(payload, reqs);
  const s = await new HTTPFacilitatorClient({ url: facilitatorUrl }).settle(payload, reqs);
  if (!s.success || typeof s.transaction !== 'string' || !s.transaction) throw Error(`Settlement failed: ${s.errorReason ?? 'unknown'}`);
  return { payer: String(s.payer ?? ''), transaction: s.transaction, network: String(s.network ?? network),
    ...(s.amount ? { amount: s.amount } : {}) };
}

// Settled payments are final; a retry of the same payment resumes its original job
// instead of charging again. Keyed by the exact payment payload bytes.
const settledJobs = new Map();

function textResult(skill, page, task, beta) {
  const body = typeof page?.content === 'string' ? page.content.slice(0, 12000) : '';
  // Older extension builds send only metadata for research, not the body.
  const metadata = [page?.description, ...(Array.isArray(page?.headings) ? page.headings.slice(0, 5) : [])]
    .filter(v => typeof v === 'string').map(v => v.slice(0, 240)).join('\n');
  const lines = [...new Set((body || metadata).split(/(?<=[.!?])\s+|\n+/u).map(x => x.trim()).filter(Boolean))];
  if (!lines.length) return 'No readable page text was supplied. Open an article and request a new quote.';
  const terms = [...new Set(task.toLowerCase().match(/\b[a-z]{4,}\b/g) || [])];
  const score = line => terms.filter(t => line.toLowerCase().includes(t)).length + Number(beta && /\d/.test(line));
  const evidence = lines.sort((a,b) => score(b) - score(a)).slice(0, beta ? 5 : 3);
  const heading = skill === 'notes' ? 'Page notes' : body ? 'Evidence from this page' : 'Research from page metadata only';
  const bullets = evidence.map((s,i) => `${skill === 'research' ? `[${i + 1}]` : '-'} ${s.slice(0, beta ? 520 : 280)}`);
  return [heading, ...bullets, ...(skill === 'research' ? ['Scope: excerpts from this page, not independently verified web research.'] : [])].join('\n');
}

async function thumbnail(task, image, beta) {
  const size = ratios.get(image?.ratio ?? '16:9');
  if (!size || image?.reference) throw Error('Unsupported thumbnail input');
  const [w,h] = size;
  const seed = createHash('sha256').update(`${task}\n${String(image?.changes ?? '').slice(0,800)}`).digest();
  const ink = beta ? '#f5f3ed' : '#171612';
  const paper = beta ? '#171612' : '#f5f3ed';
  const accent = `rgb(${seed[0]},${seed[1]},${seed[2]})`;
  // Only numeric geometry and a sanitized caption enter the SVG; no user markup or external resources.
  const title = task.trim().replace(/[^\p{L}\p{N} .,:!?-]/gu, '').slice(0, 32);
  const shape = beta ? `<path d="M0 ${h*.68} L${w*.8} 0 H${w} V${h*.68} Z" fill="${accent}"/>`
    : `<circle cx="${w*.55}" cy="${h*.29}" r="${Math.min(w,h)*.28}" fill="${accent}"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${paper}"/>${shape}
    <g fill="${ink}" font-family="sans-serif"><text x="5%" y="76%" font-size="16">${beta ? 'BETA / FIELD GUIDE' : 'ALPHA / BRIEF'}</text>
    <text x="5%" y="89%" font-size="${Math.round(w*.038)}">${title}</text></g></svg>`;
  return { mimeType: 'image/png', fileName: 'hirepros-thumbnail.png', base64: (await sharp(Buffer.from(svg)).png().toBuffer()).toString('base64') };
}

export function maker(variant, name, host) {
  if (!['alpha','beta'].includes(variant) || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.eth$/.test(name || '')) throw Error('Set MAKER_VARIANT and MAKER_ENS_NAME.');
  if (!host) throw Error('Set RENDER_EXTERNAL_HOSTNAME or HIREPROS_PUBLIC_HOST.');
  const loopback = host.startsWith('127.0.0.1') || host.startsWith('localhost');
  const endpoint = `${loopback ? 'http' : 'https'}://${host}/task`;
  const payTo = process.env.HEDERA_PAY_TO, amount = process.env.HEDERA_PRICE_TINYBARS || '50000000';
  const paid = hederaAccount(payTo) && tinybars(amount);
  if (payTo && !paid) throw Error('HEDERA_PAY_TO must be a Hedera account like 0.0.12345 and the price a positive tinybar integer.');
  let rendering = false;
  return createServer(async (req,res) => {
    const reply = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); };
    if (req.headers.host !== host) return reply(403,{error:'Unexpected host.'});
    res.setHeader('HirePros-Agent-Name',name);
    if (req.method === 'GET' && req.url === '/health') return reply(200,{ name, skills, variant, ready:true, paid });
    const quote = req.url === '/task/quote';
    if (req.method !== 'POST' || (!quote && req.url !== '/task')) return reply(404,{error:'Unknown route.'});
    if (req.headers.origin || req.headers['content-type'] !== 'application/json') return reply(403,{error:'Use the registry.'});
    try {
      const chunks = []; let length = 0;
      for await (const chunk of req) {
        length += chunk.length;
        if (length > 500000) return reply(413,{error:'Brief too large.'});
        chunks.push(chunk);
      }
      const input = JSON.parse(Buffer.concat(chunks).toString());
      const { task, skill, page, image, maker: requested } = input;
      if (!skills.includes(skill) || (quote && requested !== name) || (skill === 'thumbnail' && (image?.hasReference || image?.reference))) return reply(quote ? 204 : 422,{error:'Unsupported task.'});
      if (typeof task !== 'string' || !task.trim() || task.length > 4000) return reply(400,{error:'Invalid task.'});
      if (quote && skill === 'form' && (!Number.isInteger(input.fieldCount) || input.fieldCount < 1 || input.fieldCount > 12)) {
        return reply(204,{error:'Open a page with editable fields.'});
      }
      const execute = () => skill === 'form' ? formResult(task, page, input.sourceText, variant === 'beta')
        : skill === 'thumbnail' ? thumbnail(task,image,variant === 'beta').then(image => ({
          result:'Template thumbnail generated locally.',fills:[],image
        })) : {result:textResult(skill,page,task,variant === 'beta'),fills:[]};

      if (paid) {
        // Every contact is an exact-price x402 challenge. The same challenge prices
        // the quote and gates execution; payment is verified before work and settled
        // on delivery, so a buyer never pays for a task the maker did not run.
        const signature = req.headers['payment-signature'];
        if (!signature) {
          try { res.setHeader('Payment-Required', await challenge(endpoint, payTo, amount)); }
          catch { return reply(503,{error:'Payment facilitator unavailable. Try again shortly.'}); }
          return reply(402,{error:'Payment required.'});
        }
        if (quote) return reply(200,{amount});
        const key = createHash('sha256').update(signature).digest('hex');
        if (!settledJobs.has(key)) {
          settledJobs.set(key, (async () => {
            const payload = decodePayment(signature);
            await verifyPayment(payload, endpoint, payTo, amount);
            const output = await execute();
            const settlement = await settlePayment(payload, endpoint, payTo, amount);
            return { output, settlement };
          })());
          settledJobs.get(key).catch(() => settledJobs.delete(key));
        }
        let job;
        try { job = await settledJobs.get(key); }
        catch (e) { return reply(402,{error: e instanceof Error && e.message.length < 180 ? e.message : 'Payment rejected.'}); }
        res.setHeader('Payment-Response', encodePaymentResponseHeader({ success:true, transaction:job.settlement.transaction,
          network:job.settlement.network, payer:job.settlement.payer, ...(job.settlement.amount ? { amount:job.settlement.amount } : {}) }));
        return reply(200, job.output);
      }

      if (quote) { res.setHeader('HirePros-Price','0'); return reply(200,{amount:'0'}); }
      if (skill !== 'thumbnail') return reply(200,await execute());
      if (rendering) return reply(429,{error:'Renderer busy.'});
      rendering = true;
      try { return reply(200,await execute()); }
      finally { rendering = false; }
    } catch { return reply(400,{error:'Invalid task input.'}); }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 4176);
  const host = process.env.HIREPROS_PUBLIC_HOST || process.env.RENDER_EXTERNAL_HOSTNAME;
  maker(process.env.MAKER_VARIANT, process.env.MAKER_ENS_NAME, host || `127.0.0.1:${port}`)
    .listen(port, host ? '0.0.0.0' : '127.0.0.1', () => console.log(`Maker listening on port ${port}`));
  if (process.env.HEDERA_PAY_TO) hederaKind().then(() => console.log('x402 payment mode ready')).catch(e => console.error('x402 facilitator prefetch failed:', e.message));
}
