import type { FieldFill, PageContext } from './page.js';
import type { ImageArtifact } from './image.js';
export const templateSkills = ['email', 'video', 'research'] as const;
export const skills = [...templateSkills, 'form', 'notes', 'thumbnail'] as const;
export type Skill = typeof skills[number];
export function isSkill(value: unknown): value is Skill {
  return skills.some(skill => skill === value);
}
export interface Agent {
  name: string; endpoint: string; skill: Skill; demo: boolean;
  payTo?: string;
  /** Every capability this maker offers, when its agent-context declares several. `skill` stays the primary. */
  skills?: Skill[];
  /** Per-skill usage pricing metadata published in agent-context (tinybars), informational for bidders. */
  pricing?: Record<string, { baseTinybars?: string; perKilobyteTinybars?: string }>;
}
export interface Listing extends Agent {
  managed: boolean; enabled: boolean; completed: number; accepted: number; rejected: number;
  ratingSource?: 'hcs' | 'sepolia' | 'unavailable';
}
export interface RunRecord {
  reviewTx?: string;
  id: string;
  name: string;
  skill: Skill;
  verdict: 'accept' | 'reject' | null;
  channel: 'extension' | 'console';
  quote: string;
  latencyMs: number | null;
  createdAt: number;
}
export interface LedgerEntry {
  amountUnverified?: boolean;
  id: string;
  createdAt: number;
  direction: 'revenue' | 'cost';
  agentName: string;
  amountTinybars: string;
  asset: string;
  network: string;
  counterparty: string;
  purpose: string;
  txId: string;
}
export interface HealthCheck {
  name: string;
  status: 'online-free' | 'online-x402' | 'offline';
  latencyMs: number;
  quote?: string;
  payTo?: string;
  detail: string;
}
export interface AnalyticsSnapshot extends Snapshot {
  manualLedgerEnabled: boolean;
  recentRuns: RunRecord[];
  ledger: LedgerEntry[];
  readiness: {
    ensRpcConfigured: boolean;
    paidMakersCount: number;
    hasRevenueTx: boolean;
    hasCostTx: boolean;
    facilitatorUrl: string;
    hcsTopic: string | null;
  };
}
export interface Snapshot {
  demo: boolean; agents: Listing[];
  localAgents?: boolean;
}
export interface Route { name: string; endpoint: string; skill: Skill; accepted: number; rejected: number; ratingSource?: Listing['ratingSource'] }
// The x402 exact-payment requirement a paid maker validated at quote time. The buyer's
// wallet signs against exactly this object; the bid ticket already binds the price.
export interface PaymentRequirement {
  scheme: string; network: string; asset: string; amount: string; payTo: string;
  maxTimeoutSeconds: number; extra: Record<string, unknown>;
}
export interface PaymentReceipt { payer: string; transaction: string; network: string; amount?: string }
export interface Candidate extends Route { score: number; quote: string; ticket: string; paymentRequirements?: PaymentRequirement }
export interface TaskResult {
  result: string;
  fields?: Record<string, string>;
  fills?: FieldFill[];
  image?: ImageArtifact;
}
export interface ExtensionRun extends TaskResult {
  reviewMode?: 'hcs'|'sandbox';
  rateToken?: string;
  id: string; name: string; skill: Skill; accepted: number; rejected: number; score: number;
  payment?: PaymentReceipt;
}

export function classify(text: string, page?: PageContext): Skill {
  if (/\b(summari[sz]e|summary|short notes|page notes|take notes|key points)\b/i.test(text)) return 'notes';
  if (/\b(generate|draw|create|design|make)\b.*\b(image|thumbnail|picture|artwork)\b/i.test(text)) return 'thumbnail';
  if (/\b(fill|complete)\b.*\b(form|fields)\b/i.test(text)) return 'form';
  if (/\b(email|mail|inbox|reply|letter)\b/i.test(text)) return 'email';
  if (/\b(video|youtube|thumbnail|channel|vlog)\b/i.test(text)) return 'video';
  if (/\b(research|investigate|sources|compare)\b/i.test(text)) return 'research';
  if (page) {
    const context = [page.title, page.description, ...page.headings].join(' ');
    if (page.fields.some(field => field.role === 'subject') || /\b(email|inbox|compose)\b/i.test(context)) return 'email';
    if (/\b(video|youtube|vlog)\b/i.test(context)
      || (page.fields.some(field => field.role === 'title') && page.fields.some(field => field.role === 'description'))) return 'video';
  }
  return 'research';
}

export function localSkill(skill: Skill): Skill {
  return skill === 'research' ? 'notes' : skill === 'email' || skill === 'video' ? 'form' : skill;
}
export const score = (a: Listing) => a.ratingSource && a.accepted+a.rejected > 0
  ? a.accepted/(a.accepted+a.rejected) : (a.accepted + 1) / (a.accepted + a.rejected + 2);
/** A maker matches a requested capability when it is any of its declared skills. */
export function offersSkill(agent: { skill: Skill; skills?: Skill[] }, skill: Skill): boolean {
  return agent.skills ? agent.skills.includes(skill) : agent.skill === skill;
}
export function rankedAgents(agents: Listing[], skill: Skill): Listing[] {
  return agents.filter(a => a.enabled && offersSkill(a, skill))
    .sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name));
}
export function selectAgent(agents: Listing[], skill: Skill): Listing | undefined {
  return rankedAgents(agents, skill)[0];
}
