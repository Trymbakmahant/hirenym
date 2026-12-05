import { createPublicClient, http, isAddress, zeroAddress } from 'viem';
import { sepolia } from 'viem/chains';
import { normalize } from 'viem/ens';
import type { AgentCard } from '../packages/contracts/agent.js';
import { isSkill, type Agent } from '../packages/contracts/tasks.js';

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

export async function resolveAgent(input: unknown): Promise<AgentCard> {
  const name = agentName(input);
  const { SEPOLIA_RPC_URL: rpc } = process.env;
  const resolver = process.env.ENSV2_UNIVERSAL_RESOLVER || undefined;
  if (!rpc) throw Error('Registry operator: configure SEPOLIA_RPC_URL.');
  if (resolver !== undefined && (!isAddress(resolver) || resolver === zeroAddress)) throw Error('Invalid Universal Resolver override.');
  const client = createPublicClient({ chain: sepolia, transport: http(rpc) });
  if (await client.getChainId() !== sepolia.id) throw Error('RPC is not on Sepolia.');
  const read = (key: string) => client.getEnsText({ name, key, universalResolverAddress: resolver });
  const [endpoint, context] = await Promise.all([read('agent-endpoint[web]'), read('agent-context')]);
  if (!endpoint) throw Error('No agent-endpoint[web] record found on Sepolia.');
  return { name, network: 'sepolia', endpoint: webDestination(endpoint), context: context ?? '' };
}

// HirePros-specific metadata inside ENSIP-26 agent-context, not an ENS rating standard.
export function taskAgent(card: AgentCard): Agent {
  let config;
  try {
    const context = JSON.parse(card.context);
    config = context?.hirepros ?? context?.hirenym;
  } catch { /* handled below */ }
  if (!isSkill(config?.skill) || typeof config.taskPath !== 'string' || !config.taskPath.startsWith('/')) {
    throw Error('Publish hirepros.skill and hirepros.taskPath in agent-context.');
  }
  const web = new URL(card.endpoint);
  const endpoint = new URL(config.taskPath, web);
  if (endpoint.origin !== web.origin || endpoint.hash || endpoint.search) throw Error('Invalid same-origin task path.');
  const payTo = config.hederaTestnetPayTo;
  if (payTo !== undefined && (typeof payTo !== 'string' || !/^0\.0\.[1-9]\d{0,18}$/.test(payTo)))
    throw Error('Invalid Hedera testnet recipient in agent-context.');
  return { name: card.name, skill: config.skill, endpoint: webDestination(endpoint.href), demo: false, ...(payTo ? { payTo } : {}) };
}
