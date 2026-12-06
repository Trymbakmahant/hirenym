import {
  decodePaymentRequiredHeader, encodePaymentRequiredHeader,
  decodePaymentSignatureHeader, encodePaymentResponseHeader,
  HTTPFacilitatorClient,
} from '@x402/core/http';
import { ExactHederaScheme } from '@x402/hedera/exact/server';

const network = 'hedera:testnet', asset = '0.0.0';
const facilitatorUrl = 'https://x402.org/facilitator';
const account = (value: unknown): value is string => typeof value === 'string' && /^0\.0\.[1-9]\d{0,18}$/.test(value);
const tinybars = (value: unknown): value is string => typeof value === 'string' && /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n;

// The facilitator's exact-hedera-testnet kind barely changes; cache it briefly so
// fleet quotes and verify/settle pairs do not multiply discovery calls.
let kindCache: { kind: FacilitatorKind; expires: number } | undefined;
type FacilitatorKind = { x402Version: number; scheme: string; network: `${string}:${string}`; extra?: Record<string, unknown> };
async function hederaKind(): Promise<FacilitatorKind> {
  if (kindCache && kindCache.expires > Date.now()) return kindCache.kind;
  const response = await fetch(`${facilitatorUrl}/supported`, { redirect: 'error', signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw Error('Hedera facilitator unavailable.');
  const data = await response.json();
  const kind = Array.isArray(data?.kinds) && data.kinds.find((k: Record<string, unknown>) =>
    k?.x402Version === 2 && k.scheme === 'exact' && k.network === network);
  if (!account(kind?.extra?.feePayer)) throw Error('Facilitator does not advertise exact Hedera testnet payments.');
  const typed = kind as FacilitatorKind;
  kindCache = { kind: typed, expires: Date.now() + 300_000 };
  return typed;
}

// The one Hedera payment requirement a paid maker offers, rebuilt deterministically
// so the challenge issued at quote time and the settlement check at run time agree.
export async function hederaRequirements(endpoint: string, payTo: string, amount: string) {
  const url = new URL(endpoint);
  const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  if (!account(payTo) || !tinybars(amount) || (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:'))) {
    throw Error('Invalid paid maker configuration.');
  }
  const kind = await hederaKind();
  const scheme = new ExactHederaScheme();
  return scheme.enhancePaymentRequirements({
    scheme: 'exact', network, asset, amount, payTo, maxTimeoutSeconds: 120, extra: {}
  }, kind, []);
}

export async function hederaChallenge(endpoint: string, payTo: string, amount: string) {
  const requirement = await hederaRequirements(endpoint, payTo, amount);
  return encodePaymentRequiredHeader({ x402Version: 2, resource: { url: endpoint, description: 'Page notes', mimeType: 'application/json' },
    accepts: [requirement] });
}

// Validate one exact-Hedera-testnet requirement the way the router expects it, then
// render the exact price a buyer will pay. Shared by challenge parsing and by the
// run-time check that the buyer's payment matches the ticketed quote.
export function hederaRequirementValid(r: any, expectedPayTo: string | undefined): boolean {
  return !!r && r.scheme === 'exact' && r.network === network && r.asset === asset && r.payTo === expectedPayTo
    && tinybars(r.amount) && account(r.extra?.feePayer) && Number.isSafeInteger(r.maxTimeoutSeconds)
    && r.maxTimeoutSeconds > 0 && Object.keys(r.extra ?? {}).every(k => k === 'feePayer');
}
export function hederaPriceDisplay(amountTinybars: string, payTo: string): string {
  const n = BigInt(amountTinybars), fraction = String(n % 100000000n).padStart(8, '0').replace(/0+$/, '');
  return `${n / 100000000n}${fraction ? '.' + fraction : ''} HBAR / request · ${network} → ${payTo} (x402)`;
}

export function hederaQuote(header: unknown, endpoint: string, expectedPayTo?: string): string | undefined {
  const { requirements } = inspectHederaChallenge(header, endpoint, expectedPayTo);
  if (requirements) return hederaPriceDisplay(requirements.amount, requirements.payTo);
}

// Extract the validated payment requirements from a maker's 402 challenge so the
// registry can hand them to the buyer's wallet and bind them into the bid ticket.
export function hederaRequirementsFromChallenge(header: unknown, endpoint: string, expectedPayTo?: string) {
  return inspectHederaChallenge(header, endpoint, expectedPayTo).requirements;
}

export function inspectHederaChallenge(header: unknown, endpoint: string, expectedPayTo?: string) {
  try {
    if (typeof header !== 'string' || header.length > 16384) throw Error();
    const challenge = decodePaymentRequiredHeader(header);
    if (challenge.x402Version !== 2 || challenge.resource?.url !== endpoint || !Array.isArray(challenge.accepts)) throw Error();
    let mismatch: string | undefined;
    for (const r of challenge.accepts) {
      if (!r || !account(r.payTo) || !hederaRequirementValid(r, r.payTo)) continue;
      if (r.payTo === expectedPayTo) return { requirements: r };
      mismatch = `payout mismatch (ENS: ${expectedPayTo ?? 'unset'}, maker: ${r.payTo})`;
    }
    if (mismatch) return { error: mismatch };
  } catch { /* Never treat an invalid paid challenge as a free quote. */ }
  return { error: 'invalid x402 challenge or resource URL' };
}

export type HederaSettlement = { payer: string; transaction: string; network: string; amount?: string };

// Decode a buyer's PAYMENT-SIGNATURE header into the payload the facilitator consumes.
export function decodeHederaPayment(header: unknown) {
  if (typeof header !== 'string' || !header || header.length > 32768) throw Error('Payment required.');
  try { return decodePaymentSignatureHeader(header); } catch { throw Error('Malformed payment signature.'); }
}

function matchesQuotedRequirement(payload: ReturnType<typeof decodeHederaPayment>, requirements: Awaited<ReturnType<typeof hederaRequirements>>) {
  const accepted = payload?.accepted;
  if (!accepted || accepted.scheme !== requirements.scheme || accepted.network !== requirements.network
    || accepted.asset !== requirements.asset || accepted.payTo !== requirements.payTo || accepted.amount !== requirements.amount) {
    throw Error('Payment does not match the quoted requirement.');
  }
}

// Verification precedes any work: the facilitator checks the signature and balances.
export async function verifyHederaPayment(payload: ReturnType<typeof decodeHederaPayment>, endpoint: string, payTo: string, amount: string) {
  const requirements = await hederaRequirements(endpoint, payTo, amount);
  matchesQuotedRequirement(payload, requirements);
  const facilitator = new HTTPFacilitatorClient({ url: facilitatorUrl });
  const verification = await facilitator.verify(payload, requirements);
  if (!verification.isValid) throw Error(`Payment rejected: ${verification.invalidReason ?? 'invalid'}`);
}

// Settlement runs after delivery: the facilitator co-signs and submits the transfer
// on Hedera testnet, and the transaction id becomes the maker's payment receipt.
export async function settleHederaPayment(payload: ReturnType<typeof decodeHederaPayment>, endpoint: string, payTo: string, amount: string): Promise<HederaSettlement> {
  const requirements = await hederaRequirements(endpoint, payTo, amount);
  matchesQuotedRequirement(payload, requirements);
  const facilitator = new HTTPFacilitatorClient({ url: facilitatorUrl });
  const settlement = await facilitator.settle(payload, requirements);
  if (!settlement.success || typeof settlement.transaction !== 'string' || !settlement.transaction) {
    throw Error(`Settlement failed: ${settlement.errorReason ?? 'unknown'}`);
  }
  return { payer: String(settlement.payer ?? ''), transaction: settlement.transaction, network: String(settlement.network ?? network),
    ...(settlement.amount ? { amount: settlement.amount } : {}) };
}

// The maker echoes the settlement back in the PAYMENT-RESPONSE header so the router
// can record the exact testnet transaction that paid for the job.
export function hederaSettlementHeader(settlement: HederaSettlement) {
  return encodePaymentResponseHeader({ success: true, transaction: settlement.transaction, network: settlement.network as `${string}:${string}`,
    payer: settlement.payer, ...(settlement.amount ? { amount: settlement.amount } : {}) });
}

// --- HCS audit trail ----------------------------------------------------------
// Every settled revenue and input-cost transaction is published as a compact JSON
// audit record to a Hedera Consensus Service topic, so the agent's profit trail is
// anchored onchain in order, not just in local SQLite. Operator-opt-in: without
// HEDERA_AUDIT_ACCOUNT/HEDERA_AUDIT_KEY the audit trail is simply off.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const auditTopicCachePath = '.data/hcs-topic.json';
let auditTopicId: string | undefined;
let auditClient: import('@hiero-ledger/sdk').Client | undefined;

async function auditSetup(): Promise<string | undefined> {
  if (auditTopicId) return auditTopicId;
  const account = process.env.HEDERA_AUDIT_ACCOUNT, keyDer = process.env.HEDERA_AUDIT_KEY;
  if (!account || !keyDer || !/^0\.0\.[1-9]\d{0,18}$/.test(account)) return undefined;
  const { Client, PrivateKey, AccountId, TopicCreateTransaction, TopicMessageSubmitTransaction } = await import('@hiero-ledger/sdk');
  if (!auditClient) {
    auditClient = Client.forTestnet();
    auditClient.setOperator(AccountId.fromString(account), PrivateKey.fromStringDer(keyDer));
  }
  if (process.env.HEDERA_HCS_TOPIC && /^0\.0\.[1-9]\d{0,18}$/.test(process.env.HEDERA_HCS_TOPIC)) {
    auditTopicId = process.env.HEDERA_HCS_TOPIC;
    return auditTopicId;
  }
  try {
    const cached = JSON.parse(readFileSync(auditTopicCachePath, 'utf8'));
    if (cached?.topic && typeof cached.topic === 'string' && cached.account === account) {
      auditTopicId = cached.topic;
      return auditTopicId;
    }
  } catch { /* first run: create below */ }
  const tx = await new TopicCreateTransaction().setTopicMemo('hirepros audit trail').execute(auditClient);
  const receipt = await tx.getReceipt(auditClient);
  const topic = receipt.topicId?.toString();
  if (!topic) throw Error('HCS topic creation failed.');
  auditTopicId = topic;
  mkdirSync('.data', { recursive: true });
  writeFileSync(auditTopicCachePath, JSON.stringify({ topic, account }, null, 2) + '\n', { mode: 0o600 });
  console.log(`HCS audit topic created: ${topic} — https://hashscan.io/testnet/topic/${topic}`);
  return topic;
}

export interface AuditRecord {
  jobId: string; direction: 'revenue' | 'cost'; amountTinybars: string; counterparty: string; txId: string;
}

// Best-effort publish: audit failure never breaks a paid job. Errors surface in the operator log.
export async function hederaAudit(record: AuditRecord): Promise<void> {
  try {
    const topic = await auditSetup();
    if (!topic || !auditClient) return;
    const { TopicMessageSubmitTransaction } = await import('@hiero-ledger/sdk');
    const message = JSON.stringify({ v: 1, at: Date.now(), ...record });
    const tx = await new TopicMessageSubmitTransaction().setTopicId(topic).setMessage(message).execute(auditClient);
    await tx.getReceipt(auditClient);
  } catch (error) {
    console.error('HCS audit publish failed:', error instanceof Error ? error.message : error);
  }
}

// The topic id for dashboard display, without triggering creation.
export function hederaAuditTopicConfigured(): string | undefined {
  if (auditTopicId) return auditTopicId;
  if (process.env.HEDERA_HCS_TOPIC && /^0\.0\.[1-9]\d{0,18}$/.test(process.env.HEDERA_HCS_TOPIC)) return process.env.HEDERA_HCS_TOPIC;
  try {
    const cached = JSON.parse(readFileSync(auditTopicCachePath, 'utf8'));
    if (cached?.topic && typeof cached.topic === 'string') return cached.topic;
  } catch { /* not yet created */ }
  return undefined;
}
