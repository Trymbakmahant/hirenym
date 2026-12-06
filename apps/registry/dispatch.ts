import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { request as loopbackRequest } from 'node:http';
import ipaddr from 'ipaddr.js';
import type { Agent, HealthCheck, TaskResult } from '../../packages/contracts/tasks.js';
import { legacyFills, validateFills, type PageContext } from '../../packages/contracts/page.js';
import { parseImageArtifact, type ImageBrief } from '../../packages/contracts/image.js';
import { hederaPriceDisplay, inspectHederaChallenge } from '../../sponsors/hedera.js';
import { encodePaymentSignatureHeader, decodePaymentResponseHeader } from '@x402/core/http';

export function publicIP(address: string) {
  return ipaddr.process(address).range() === 'unicast';
}
async function destination(endpoint: string) {
  const url = new URL(endpoint);
  if (url.protocol !== 'https:' || (url.port && url.port !== '443')) throw Error('Maker must use public HTTPS on port 443.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const answers = await lookup(host, { all: true });
  if (!answers.length || answers.some(a => !publicIP(a.address))) throw Error('Maker destination is not public.');
  return { hostname: answers[0].address, family: answers[0].family, servername: host, path: url.pathname };
}
// Competing same-skill agents carry a variant suffix: agents/notes-alpha is still the
// developer-controlled notes service, so the base name must match the agent's skill.
function localAgentEndpoint(agent: Agent) {
  const match = /^http:\/\/127\.0\.0\.1:4175\/agents\/([a-z]+)(-[a-z0-9]+)?$/.exec(agent.endpoint);
  return !!match && match[1] === agent.skill && ['form', 'notes', 'thumbnail'].includes(match[1]);
}
function allowedDemo(agent: Agent) {
  return agent.endpoint === 'http://127.0.0.1:4174/task' || localAgentEndpoint(agent);
}
export type Quote = { quote: string; requirements?: ReturnType<typeof inspectHederaChallenge>['requirements'] };
type Bid = Quote | { error: string };
// Hosted makers can sleep between jobs; give a buyer's quote time to wake them.
export async function requestQuote(agent: Agent, brief: string, timeoutMs = 90_000): Promise<Bid> {
  try {
    const url = new URL(agent.endpoint);
    if (agent.demo && !allowedDemo(agent)) return { error: 'unknown local maker' };
    const target = agent.demo ? { hostname: url.hostname, port: url.port } : await destination(agent.endpoint);
    return await new Promise<Bid>((resolve, reject) => {
      const req = (agent.demo ? loopbackRequest : request)({ ...target, path: `${url.pathname.replace(/\/$/, '')}/quote`,
        method: 'POST', agent: false, signal: AbortSignal.timeout(timeoutMs),
        headers: { Host: url.host, 'Content-Type': 'application/json' } }, res => {
        // Mutual verification: a live maker must declare the exact ENS name it serves,
        // so records copied onto another name cannot redirect traffic or reputation.
        // Demo agents are operator-run templates and skip the handshake.
        if (!agent.demo) {
          const declared = res.headers['hirepros-agent-name'];
          if (declared !== agent.name) { res.destroy(); resolve({ error: 'maker did not confirm its ENS identity' }); return; }
        }
        // A free bid must be explicit. A generic HTTP 200 is not a price. A paid x402
        // bid carries the validated payment requirements for the buyer's wallet.
        if (res.statusCode === 402) {
          const challenge = res.headers['payment-required'];
          const { requirements, error } = inspectHederaChallenge(challenge, agent.endpoint, agent.payTo);
          res.destroy();
          resolve(requirements ? { quote: hederaPriceDisplay(requirements.amount, requirements.payTo), requirements } : { error });
          return;
        }
        const price = res.statusCode === 200 && res.headers['hirepros-price'] === '0' ? 'Free / request' : undefined;
        res.destroy();
        resolve(price ? { quote: price } : { error: `no acceptable quote (HTTP ${res.statusCode})` });
      });
      req.on('error', reject);
      req.end(brief);
    });
  } catch (error) {
    return {error: error instanceof Error && error.name === 'AbortError'
      ? `quote timed out after ${timeoutMs / 1000}s` : 'maker unreachable'};
  }
}
export async function probeAgent(agent: Agent): Promise<HealthCheck> {
  const started = Date.now();
  const bid = await requestQuote(agent, JSON.stringify({ maker: agent.name, task: 'Health check', skill: agent.skill, fieldCount: 0 }), 4_000);
  const latencyMs = Date.now() - started;
  if ('error' in bid) {
    return {
      name: agent.name,
      status: 'offline',
      latencyMs,
      ...(agent.payTo ? { payTo: agent.payTo } : {}),
      detail: bid.error,
    };
  }
  const x402 = bid.quote !== 'Free / request';
  return {
    name: agent.name,
    status: x402 ? 'online-x402' : 'online-free',
    latencyMs,
    quote: bid.quote,
    ...(agent.payTo ? { payTo: agent.payTo } : {}),
    detail: x402 ? 'x402 quote active' : 'Free quote active',
  };
}
// A buyer payment is the decoded x402 payload the extension wallet produced. The
// registry never sees keys: it forwards the signature verbatim and reads the receipt.
export type PaymentPayload = Record<string, unknown>;
export type Settlement = { payer: string; transaction: string; network: string; amount?: string };
export type InputCost = { txId: string; amount: string; supplier: string };

function inputCostFromHeader(header: unknown): InputCost | undefined {
  if (typeof header !== 'string' || !header || header.length > 2000) return;
  try {
    const c = JSON.parse(header);
    if (typeof c?.txId !== 'string' || c.txId.length > 200 || typeof c?.amount !== 'string'
      || !/^\d{1,19}$/.test(c.amount) || typeof c?.supplier !== 'string') return;
    return { txId: c.txId, amount: c.amount, supplier: String(c.supplier) };
  } catch { return; }
}

function settlementFromHeader(header: unknown): Settlement | undefined {
  if (typeof header !== 'string' || !header || header.length > 16384) return;
  try {
    const s = decodePaymentResponseHeader(header);
    if (!s?.success || typeof s.transaction !== 'string' || !s.transaction || s.transaction.length > 200) return;
    return { payer: String(s.payer ?? ''), transaction: s.transaction, network: String(s.network ?? 'hedera:testnet'),
      ...(typeof s.amount === 'string' && s.amount ? { amount: s.amount } : {}) };
  } catch { return; }
}

export function makerPaymentError(body: string): string {
  // Maker text is untrusted. Surface protocol codes and fixed guidance, not arbitrary instructions.
  let reason: unknown;
  try { reason = JSON.parse(body).error; } catch { /* Some makers return no JSON. */ }
  if (typeof reason === 'string') {
    if (/insufficient.{0,16}balance|insufficient_payer_balance/i.test(reason))
      return 'Maker reports insufficient funds. Check the buyer wallet balance on Hedera testnet.';
    if (/does not match the quoted|requirement_mismatch/i.test(reason))
      return 'The maker reports a different payment requirement. Request a fresh quote.';
    if (/signature_invalid/i.test(reason)) return 'Maker could not verify the signature. Check the buyer account and key on testnet.';
    const code = /\b(invalid_exact_hedera_[a-z_]{1,65})\b/.exec(reason)?.[1];
    if (code) return `Maker payment error: ${code}.`;
    const http = /Facilitator (verify|settle) failed \((\d{3})\)/i.exec(reason);
    if (http) return `Maker reports facilitator ${http[1]} failed (HTTP ${http[2]}). Check wallet activity before retrying.`;
  }
  return 'Maker returned HTTP 402 without a usable reason. Check wallet activity before retrying.';
}

export async function dispatch(agent: Agent, task: string, page?: PageContext, image?: ImageBrief, sourceText?: string,
  payment?: PaymentPayload, documentMeta?: { format: string; bytes: number },
  runSkill?: string): Promise<TaskResult & { payment?: Settlement; inputCost?: InputCost }> {
  // The run skill is the buyer-requested capability (one of the maker's declared
  // skills), and document metadata is forwarded so usage pricing recomputes exactly.
  const payload = JSON.stringify({ task, skill: runSkill ?? agent.skill, page, image, sourceText, document: documentMeta });
  const maxBytes = (runSkill ?? agent.skill) === 'thumbnail' ? 3_000_000 : 32768;
  const paymentHeader = payment ? encodePaymentSignatureHeader(payment as never) : undefined;
  let raw: string;
  let settlement: Settlement | undefined;
  let inputCost: InputCost | undefined;
  if (agent.demo) {
    // Explicitly allow only the developer-controlled local services.
    const local = localAgentEndpoint(agent);
    if (!allowedDemo(agent)) throw Error('Unknown local maker destination.');
    const res = await fetch(agent.endpoint, { method: 'POST', body: payload,
      headers: { 'Content-Type': 'application/json', ...(paymentHeader ? { 'Payment-Signature': paymentHeader } : {}) },
      redirect: 'error', signal: AbortSignal.timeout(local ? 180000 : 8000) });
    settlement = settlementFromHeader(res.headers.get('payment-response'));
    inputCost = inputCostFromHeader(res.headers.get('hirepros-input-cost'));
    if (!res.ok) {
      const error = await res.json().catch(() => ({})) as { error?: unknown };
      throw Error(typeof error.error === 'string' && error.error.length < 180 ? error.error : 'Start the local maker service and try again.');
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (!res.body) throw Error('Maker returned no result.');
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > maxBytes) throw Error('Maker response too large.');
      chunks.push(chunk);
    }
    raw = Buffer.concat(chunks).toString('utf8');
  } else {
    const url = new URL(agent.endpoint);
    const target = await destination(agent.endpoint);
    // Connect to the vetted IP; preserve the hostname for TLS verification and HTTP.
    const outcome = await new Promise<{ raw: string; settlement?: Settlement }>((resolve, reject) => {
      const req = request({ ...target,
        method: 'POST', agent: false, signal: AbortSignal.timeout(180000),
        headers: { Host: url.host, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload),
          ...(paymentHeader ? { 'Payment-Signature': paymentHeader } : {}) }
      }, res => {
        const paid = settlementFromHeader(res.headers['payment-response']);
        inputCost = inputCostFromHeader(res.headers['hirepros-input-cost']);
        const refused = res.statusCode === 402;
        if (!refused && res.statusCode !== 200) { res.destroy(); reject(Error('Maker declined the task.')); return; }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('error', reject);
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > (refused ? 2048 : maxBytes)) { res.destroy(Error(refused ? makerPaymentError('') : 'Maker response too large.')); return; }
          chunks.push(chunk);
        });
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          if (refused) reject(Error(makerPaymentError(raw)));
          else resolve({ raw, settlement: paid });
        });
      });
      req.on('error', reject);
      req.end(payload);
    });
    raw = outcome.raw;
    settlement = outcome.settlement;
  }
  const parsed = JSON.parse(raw);
  if (payment && !settlement) throw Error('Maker did not return a settlement receipt.');
  const result = typeof parsed?.result === 'string' ? parsed.result : typeof parsed?.text === 'string' ? parsed.text : '';
  if (!result.trim() || result.length > 16000) throw Error('Invalid maker result.');
  const fields: Record<string, string> = {};
  if (parsed?.fields && typeof parsed.fields === 'object') {
    for (const [key, value] of Object.entries(parsed.fields)) {
      if (['title', 'description', 'subject', 'body'].includes(key) && typeof value === 'string' && value.length <= 8000) {
        fields[key] = value;
      }
    }
  }
  return { result, fields: Object.keys(fields).length ? fields : undefined,
    image: (runSkill ?? agent.skill) === 'thumbnail' ? parseImageArtifact(parsed.image) : undefined,
    fills: page ? (parsed.fills === undefined ? legacyFills(result, fields, page) : validateFills(parsed.fills, page)) : undefined,
    ...(settlement ? { payment: settlement } : {}),
    ...(inputCost ? { inputCost } : {}) };
}
