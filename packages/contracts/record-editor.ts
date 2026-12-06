export type Draft = { endpoint: string; taskPath: string; skills: string[]; payTo: string; prices: Record<string, string> };
type Fields = Record<string, unknown>;
function object(value: unknown): Fields {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid agent context; no records were changed.');
  return value as Fields;
}

export function readDraft(endpoint: string, context: string): Draft {
  const root = object(JSON.parse(context || '{}'));
  const cfg = object(root.hirepros ?? root.hirenym ?? {});
  const skills = Array.isArray(cfg.skills) ? cfg.skills : cfg.skill ? [cfg.skill] : [];
  if (!skills.every(s => typeof s === 'string')) throw Error('Invalid skill list.');
  const pricing = object(cfg.pricing ?? {});
  return { endpoint, taskPath: String(cfg.taskPath ?? ''), skills, payTo: String(cfg.hederaTestnetPayTo ?? ''),
    prices: Object.fromEntries(skills.map(s => [s, String(object(pricing[s] ?? {}).baseTinybars ?? '')])) };
}

export function changedRecords(endpoint: string, context: string, draft: Draft): [string,string][] {
  const before = readDraft(endpoint, context);
  const root = object(JSON.parse(context || '{}')), namespace = root.hirepros == null && root.hirenym != null ? 'hirenym' : 'hirepros';
  const cfg = object(root[namespace] ?? {});
  const original = JSON.stringify(cfg);
  const writes: [string,string][] = [];
  if (draft.endpoint !== endpoint) writes.push(['agent-endpoint[web]', draft.endpoint]);
  if (draft.taskPath !== before.taskPath) cfg.taskPath = draft.taskPath;
  if (draft.payTo !== before.payTo) {
    if (draft.payTo) cfg.hederaTestnetPayTo = draft.payTo;
    else delete cfg.hederaTestnetPayTo;
  }
  if (JSON.stringify(draft.skills) !== JSON.stringify(before.skills)) {
    delete cfg.skill;
    cfg.skills = draft.skills;
  }
  const pricing = object(cfg.pricing ?? {});
  for (const s of before.skills) if (!draft.skills.includes(s)) delete pricing[s];
  for (const s of draft.skills) {
    const price = draft.prices[s] || '';
    if (price === (before.prices[s] || '')) continue;
    const entry = object(pricing[s] ?? {});
    if (price) entry.baseTinybars = price;
    else delete entry.baseTinybars;
    if (Object.keys(entry).length) pricing[s] = entry;
    else delete pricing[s];
    cfg.pricing = pricing;
  }
  if (JSON.stringify(cfg) !== original) {
    root[namespace] = cfg;
    writes.push(['agent-context', JSON.stringify(root)]);
  }
  return writes;
}
