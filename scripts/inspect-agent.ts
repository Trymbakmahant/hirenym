import { resolveAgent, taskAgent } from '../sponsors/ensv2.js';

try {
  const card = await resolveAgent(process.argv[2]);
  const agent = taskAgent(card);
  console.log(JSON.stringify({ network: card.network, name: agent.name, web: card.endpoint,
    skill: agent.skill, taskEndpoint: agent.endpoint, hederaTestnetPayTo: agent.payTo ?? null }, null, 2));
} catch {
  console.error('Unable to resolve the agent. Check the .eth name, Sepolia RPC, and published agent records.');
  process.exitCode = 1;
}
