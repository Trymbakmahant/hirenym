import { nameLifecycle, resolveAgent, sepoliaClient, taskAgent } from '../sponsors/ensv2.js';

// Registries use far-future expiries (up to uint64 max) for names that do not expire.
const when = (expiry: number) => expiry > 253402300799 ? 'never' : new Date(expiry * 1000).toISOString();

try {
  const card = await resolveAgent(process.argv[2]);
  const agent = taskAgent(card);
  console.log(JSON.stringify({ network: card.network, name: agent.name, web: card.endpoint,
    skill: agent.skill, taskEndpoint: agent.endpoint, hederaTestnetPayTo: agent.payTo ?? null,
    registrationExpiry: card.expiry ? when(card.expiry) : null }, null, 2));
  const levels = await nameLifecycle(await sepoliaClient(), card.name);
  for (const level of levels) {
    console.log(`  ${level.name}: status ${level.status}, expiry ${when(level.expiry)}, registry ${level.registry}`);
  }
} catch {
  console.error('Unable to resolve the agent. Check the .eth name, Sepolia RPC, and published agent records.');
  process.exitCode = 1;
}
