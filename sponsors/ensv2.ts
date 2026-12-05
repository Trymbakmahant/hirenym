import { bytesToHex, createPublicClient, getAddress, http, isAddress, isAddressEqual, keccak256, parseAbi, parseAbiItem, stringToBytes, zeroAddress, type Address, type PublicClient } from 'viem';
import { sepolia } from 'viem/chains';
import { normalize, packetToBytes } from 'viem/ens';
import type { AgentCard } from '../packages/contracts/agent.js';
import { isSkill, type Agent } from '../packages/contracts/tasks.js';

// Official ENSv2 Sepolia deployment, https://docs.ens.domains/learn/deployments/ ("Sepolia (ENSv2)").
const UNIVERSAL_HELPER: Address = '0xd453e5bdb62cc3bea84341b1e306319c8ffd7dfe';
const REGISTERED = 2; // PermissionedRegistry Status.REGISTERED; expiry and revocation already resolve to AVAILABLE/RESERVED.

const helperAbi = parseAbi(['function findRegistries(bytes name) view returns (address[])']);
const registryAbi = parseAbi([
  'function getState(uint256 anyId) view returns ((uint8 status, uint64 expiry, address latestOwner, uint256 tokenId, uint256 resource))',
]);
const labelEvents = [
  parseAbiItem('event LabelRegistered(uint256 indexed tokenId, bytes32 indexed labelHash, string label, address owner, uint64 expiry, address indexed sender)'),
  parseAbiItem('event LabelReserved(uint256 indexed tokenId, bytes32 indexed labelHash, string label, uint64 expiry, address indexed sender)'),
];

const dnsEncode = (name: string) => bytesToHex(packetToBytes(name));
const labelId = (label: string) => BigInt(keccak256(stringToBytes(label)));
const present = (a: Address) => !isAddressEqual(a, zeroAddress);

export function agentName(value: unknown): string {
  if (typeof value !== 'string' || value.length > 255) throw Error('Enter an ENS name.');
  const name = normalize(value.trim());
  if (!name.endsWith('.eth')) throw Error('Use a .eth name or subname on Sepolia.');
  return name;
}

export function webDestination(value: string): string {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw Error('The agent must publish an HTTPS web endpoint without credentials.');
  }
  return url.href;
}

export async function sepoliaClient(): Promise<PublicClient> {
  const { SEPOLIA_RPC_URL: rpc } = process.env;
  if (!rpc) throw Error('Registry operator: configure SEPOLIA_RPC_URL.');
  const client = createPublicClient({ chain: sepolia, transport: http(rpc) });
  if (await client.getChainId() !== sepolia.id) throw Error('RPC is not on Sepolia.');
  return client as PublicClient;
}

/** Registry ancestry of `name`: entry i is the subregistry of the i-label suffix, plus the root. Nulls mean missing. */
async function ancestry(client: PublicClient, name: string): Promise<(Address | null)[]> {
  const helper = process.env.ENSV2_UNIVERSAL_HELPER || UNIVERSAL_HELPER;
  if (!isAddress(helper) || isAddressEqual(getAddress(helper), zeroAddress)) throw Error('Invalid UniversalHelper override.');
  const out = await client.readContract({ address: helper, abi: helperAbi, functionName: 'findRegistries', args: [dnsEncode(name)] });
  return out.map(a => (present(a) ? a : null));
}

export interface LevelState {
  name: string; registry: Address; status: number; expiry: number; owner: string;
}

/**
 * Hierarchical lifecycle check: every level of `name`, leaf first, must read REGISTERED on its
 * parent registry via getState. The registry itself reports expired or unregistered labels as not
 * REGISTERED, so stale text records cannot route jobs to dead names.
 */
export async function nameLifecycle(client: PublicClient, name: string): Promise<LevelState[]> {
  const labels = name.split('.');
  const registries = await ancestry(client, name);
  const levels: { label: string; registry: Address }[] = [];
  for (let i = 0; i < labels.length; i += 1) {
    const registry = registries[i + 1];
    if (!registry) throw Error(`${labels.slice(i).join('.')} is not registered on ENSv2.`);
    levels.push({ label: labels[i], registry });
  }
  const states = await client.multicall({
    allowFailure: true,
    contracts: levels.map(({ label, registry }) => ({
      address: registry, abi: registryAbi, functionName: 'getState' as const, args: [labelId(label)],
    })),
  });
  return states.map((state, i) => {
    const level = labels.slice(i).join('.');
    if (state.status !== 'success') throw Error(`Could not read the ENSv2 state of ${level}.`);
    const { status, expiry, latestOwner } = state.result;
    return { name: level, registry: levels[i].registry, status, expiry: Number(expiry), owner: latestOwner };
  });
}

function assertLive(levels: LevelState[]) {
  for (const level of levels) {
    if (level.status === REGISTERED) continue;
    const gone = level.expiry > 0 && level.expiry * 1000 <= Date.now();
    throw Error(`${level.name} ${gone ? `expired ${new Date(level.expiry * 1000).toISOString().slice(0, 10)}` : 'is not live'} on ENSv2.`);
  }
}

async function resolveOn(client: PublicClient, name: string, resolver?: string): Promise<AgentCard> {
  const read = (key: string) => client.getEnsText({ name, key, universalResolverAddress: resolver as Address | undefined });
  const [levels, endpoint, context] = await Promise.all([nameLifecycle(client, name), read('agent-endpoint[web]'), read('agent-context')]);
  assertLive(levels);
  if (!endpoint) throw Error('No agent-endpoint[web] record found on Sepolia.');
  return { name, network: 'sepolia', endpoint: webDestination(endpoint), context: context ?? '', expiry: levels[0].expiry };
}

export async function resolveAgent(input: unknown): Promise<AgentCard> {
  const name = agentName(input);
  const resolver = process.env.ENSV2_UNIVERSAL_RESOLVER || undefined;
  if (resolver !== undefined && (!isAddress(resolver) || resolver === zeroAddress)) throw Error('Invalid Universal Resolver override.');
  return resolveOn(await sepoliaClient(), name, resolver);
}

// --- Subname discovery --------------------------------------------------------

/** Lower bound for subregistry event scans: first Sepolia block of 2026-09-15, before the official ENSv2 deployment. */
const ENSV2_START_BLOCK = 11706250n;
/** One scan call's time budget. Progress is cached, so a retry resumes where the last call stopped. */
const SCAN_DEADLINE_MS = 60000;
const MAX_SCAN_LABELS = 1000;

type Scan = { scannedTo: bigint; labels: Set<string> };
const scans = new Map<string, Scan>();

/**
 * Incremental chunked scan of a subregistry's LabelRegistered/LabelReserved events. Log scans do not
 * need archive state, so this works on pruned public RPCs; it resumes where the last scan stopped.
 */
async function scanLabels(client: PublicClient, registry: Address): Promise<string[]> {
  const key = registry.toLowerCase();
  let state = scans.get(key);
  if (!state) scans.set(key, state = { scannedTo: ENSV2_START_BLOCK - 1n, labels: new Set() });
  const latest = await client.getBlockNumber();
  const deadline = Date.now() + SCAN_DEADLINE_MS;
  let chunk = 50000n, from = state.scannedTo + 1n;
  while (from <= latest) {
    if (Date.now() > deadline) throw Error('Still scanning the subname registry. Scan again in a moment; progress is kept.');
    const to = from + chunk - 1n < latest ? from + chunk - 1n : latest;
    let logs;
    try {
      logs = await client.getLogs({ address: registry, events: labelEvents, fromBlock: from, toBlock: to });
    } catch {
      if (chunk <= 2000n) throw Error('The RPC cannot scan the subname registry. Try an RPC with wider eth_getLogs ranges.');
      chunk /= 2n;
      continue;
    }
    for (const log of logs) {
      const label = (log.args as { label?: unknown }).label;
      if (typeof label === 'string' && label && !label.includes('.')) state.labels.add(label);
    }
    state.scannedTo = to;
    from = to + 1n;
    if (state.labels.size > MAX_SCAN_LABELS) throw Error(`This subregistry has more than ${MAX_SCAN_LABELS} subnames; too many to list.`);
    if (chunk < 50000n) chunk *= 2n;
  }
  return [...state.labels];
}

export interface Fleet {
  parent: string; registry: Address; scanned: number;
  agents: Agent[]; skipped: { name: string; reason: string }[];
}

/** Discovers live agent subnames registered directly under a parent .eth name from its ENSv2 subregistry events. */
export async function discoverAgents(input: unknown): Promise<Fleet> {
  const parent = agentName(input);
  const client = await sepoliaClient();
  const resolver = process.env.ENSV2_UNIVERSAL_RESOLVER || undefined;
  const [levels, registries] = await Promise.all([nameLifecycle(client, parent), ancestry(client, parent)]);
  assertLive(levels);
  const registry = registries[0];
  if (!registry) throw Error(`${parent} has no ENSv2 subregistry. Create subnames under it first.`);
  const labels = await scanLabels(client, registry);
  const fleet: Fleet = { parent, registry, scanned: labels.length, agents: [], skipped: [] };
  for (const label of labels.slice(0, 500)) {
    const child = `${label}.${parent}`;
    try {
      fleet.agents.push(taskAgent(await resolveOn(client, agentName(child), resolver)));
    } catch (e) {
      fleet.skipped.push({ name: child, reason: e instanceof Error ? e.message.slice(0, 110) : 'Unusable as an agent.' });
    }
  }
  return fleet;
}

// HirePros-specific metadata inside ENSIP-26 agent-context, not an ENS rating standard.
// hirepros agent-context supports either the legacy single "skill" or a "skills"
// array for makers offering several capabilities behind one endpoint. Optional
// per-skill "pricing" metadata documents usage cost in tinybars for bidders.
export function taskAgent(card: AgentCard): Agent {
  let config;
  try {
    const context = JSON.parse(card.context);
    config = context?.hirepros ?? context?.hirenym;
  } catch { /* handled below */ }
  const declared: unknown[] = Array.isArray(config?.skills) ? config.skills : config?.skill !== undefined ? [config.skill] : [];
  const skills = declared.filter((s): s is NonNullable<typeof s> => true).filter(isSkill);
  if (!skills.length || skills.length !== declared.length || new Set(skills).size !== skills.length
    || typeof config?.taskPath !== 'string' || !config.taskPath.startsWith('/')) {
    throw Error('Publish hirepros.skill or hirepros.skills plus hirepros.taskPath in agent-context.');
  }
  const web = new URL(card.endpoint);
  const endpoint = new URL(config.taskPath, web);
  if (endpoint.origin !== web.origin || endpoint.hash || endpoint.search) throw Error('Invalid same-origin task path.');
  const payTo = config.hederaTestnetPayTo;
  if (payTo !== undefined && (typeof payTo !== 'string' || !/^0\.0\.[1-9]\d{0,18}$/.test(payTo)))
    throw Error('Invalid Hedera testnet recipient in agent-context.');
  const tinybarAmount = (v: unknown) => v === undefined || (typeof v === 'string' && /^\d{1,19}$/.test(v));
  const pricing: Agent['pricing'] = {};
  if (config.pricing !== undefined) {
    if (typeof config.pricing !== 'object' || config.pricing === null) throw Error('Invalid pricing metadata in agent-context.');
    for (const [skill, entry] of Object.entries(config.pricing as Record<string, Record<string, unknown>>)) {
      if (!isSkill(skill) || !skills.includes(skill) || typeof entry !== 'object' || entry === null
        || !tinybarAmount(entry.baseTinybars) || !tinybarAmount(entry.perKilobyteTinybars)
        || Object.keys(entry).some(k => !['baseTinybars', 'perKilobyteTinybars'].includes(k))) {
        throw Error('Pricing metadata must use declared skills and tinybar string amounts.');
      }
      pricing[skill] = {
        ...(entry.baseTinybars !== undefined ? { baseTinybars: entry.baseTinybars as string } : {}),
        ...(entry.perKilobyteTinybars !== undefined ? { perKilobyteTinybars: entry.perKilobyteTinybars as string } : {}),
      };
    }
  }
  return { name: card.name, skill: skills[0], endpoint: webDestination(endpoint.href), demo: false,
    ...(payTo ? { payTo } : {}),
    ...(skills.length > 1 ? { skills } : {}),
    ...(Object.keys(pricing).length ? { pricing } : {}) };
}
