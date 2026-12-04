export const skills = ['email', 'video', 'research'] as const;
export type Skill = typeof skills[number];
export function isSkill(value: unknown): value is Skill {
  return skills.some(skill => skill === value);
}
export interface Agent {
  name: string; endpoint: string; skill: Skill; demo: boolean;
}
export interface Listing extends Agent {
  managed: boolean; enabled: boolean; completed: number; accepted: number; rejected: number;
}
export interface Snapshot {
  demo: boolean; agents: Listing[];
}
export interface Route { name: string; endpoint: string; skill: Skill; accepted: number; rejected: number }

export function classify(text: string): Skill {
  if (/\b(email|mail|inbox|reply|letter)\b/i.test(text)) return 'email';
  if (/\b(video|youtube|thumbnail|channel|vlog)\b/i.test(text)) return 'video';
  return 'research';
}
export function selectAgent(agents: Listing[], skill: Skill): Listing | undefined {
  // One prior accept and reject keeps a single vote from dominating the directory.
  const score = (a: Listing) => (a.accepted + 1) / (a.accepted + a.rejected + 2);
  return agents.filter(a => a.enabled && a.skill === skill)
    .sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name))[0];
}
