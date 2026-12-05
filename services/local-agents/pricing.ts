// Usage-cost pricing for the paid notes agents: a base fee per request plus a
// per-kilobyte charge over the metered input — the task text and any attached
// document. The same inputs are visible at quote time (brief metadata) and run
// time (forwarded metadata), so the amount a buyer signs always equals the amount
// the maker verifies and settles.
export function quoteTinybars(input: { task?: unknown; document?: { bytes?: unknown } }): string {
  const base = BigInt(process.env.HEDERA_NOTES_TINYBARS || '100000000');
  const perKb = BigInt(process.env.HEDERA_NOTES_PER_KB_TINYBARS || '10000000');
  const taskBytes = typeof input.task === 'string' ? Buffer.byteLength(input.task) : 0;
  const docBytes = typeof input.document?.bytes === 'number' ? input.document.bytes : 0;
  const kilobytes = BigInt(Math.ceil((taskBytes + docBytes) / 1024));
  return (base + perKb * kilobytes).toString();
}
