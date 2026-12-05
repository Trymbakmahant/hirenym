import { decodePaymentRequiredHeader, encodePaymentRequiredHeader } from '@x402/core/http';
import { ExactHederaScheme } from '@x402/hedera/exact/server';

const network = 'hedera:testnet', asset = '0.0.0';
const account = (value: unknown): value is string => typeof value === 'string' && /^0\.0\.[1-9]\d{0,18}$/.test(value);
const tinybars = (value: unknown): value is string => typeof value === 'string' && /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n;

// Read-only SDK integration: no signing key, verify, or settle operation.
export async function hederaChallenge(endpoint: string, payTo: string, amount: string) {
  if (!account(payTo) || !tinybars(amount) || new URL(endpoint).protocol !== 'https:') throw Error('Invalid paid maker configuration.');
  const response = await fetch('https://x402.org/facilitator/supported', { redirect: 'error', signal: AbortSignal.timeout(3000) });
  if (!response.ok) throw Error('Hedera facilitator unavailable.');
  const data = await response.json();
  const kind = Array.isArray(data?.kinds) && data.kinds.find((k: Record<string, unknown>) =>
    k?.x402Version === 2 && k.scheme === 'exact' && k.network === network);
  if (!account(kind?.extra?.feePayer)) throw Error('Facilitator does not advertise exact Hedera testnet payments.');
  const scheme = new ExactHederaScheme();
  const requirement = await scheme.enhancePaymentRequirements({
    scheme: 'exact', network, asset, amount, payTo, maxTimeoutSeconds: 120, extra: {}
  }, kind, []);
  return encodePaymentRequiredHeader({ x402Version: 2, resource: { url: endpoint, description: 'Page notes', mimeType: 'application/json' },
    accepts: [requirement] });
}

export function hederaQuote(header: unknown, endpoint: string, expectedPayTo?: string): string | undefined {
  if (!account(expectedPayTo) || typeof header !== 'string' || header.length > 16384) return;
  try {
    const challenge = decodePaymentRequiredHeader(header);
    if (challenge.x402Version !== 2 || challenge.resource?.url !== endpoint || !Array.isArray(challenge.accepts)) return;
    for (const r of challenge.accepts) {
      if (r?.scheme !== 'exact' || r.network !== network || r.asset !== asset || r.payTo !== expectedPayTo
        || !tinybars(r.amount) || !account(r.extra?.feePayer) || !Number.isSafeInteger(r.maxTimeoutSeconds)
        || r.maxTimeoutSeconds <= 0 || Object.keys(r.extra).some(k => k !== 'feePayer')) continue;
      const n = BigInt(r.amount), fraction = String(n % 100000000n).padStart(8, '0').replace(/0+$/, '');
      return `${n / 100000000n}${fraction ? '.' + fraction : ''} HBAR / request · ${network} → ${expectedPayTo} (x402)`;
    }
  } catch { /* Malformed or unsupported bids are not free bids. */ }
}
