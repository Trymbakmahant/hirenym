import { createServer } from 'node:http';
import { parsePageContext } from '../../packages/contracts/page.js';
import { imageBrief } from '../../packages/contracts/image.js';
import type { TaskResult } from '../../packages/contracts/tasks.js';
import type { PageContext } from '../../packages/contracts/page.js';
import { fillForm } from './form.js';
import { pageNotes } from './notes.js';
import { generateThumbnail } from './thumbnail.js';
import { modelStatus } from './ollama.js';
import { hederaChallenge, hederaSettlementHeader, decodeHederaPayment, verifyHederaPayment, settleHederaPayment } from '../../sponsors/hedera.js';
import { quoteTinybars } from './pricing.js';

type Run = (task: string, page: PageContext | undefined, input: { sourceText?: string; image?: unknown }) => Promise<TaskResult>;



// Settled payments are final; a retry of the same payment resumes its original job
// instead of charging again. Keyed by the exact payment signature bytes.
const settledJobs = new Map<string, { output: TaskResult; settlement: { payer: string; transaction: string; network: string; amount?: string } }>();

// The profitable-agent loop: this maker earns customer revenue into its own testnet
// account and pays its input supplier out of the same account, at a lower cost, so
// revenue minus cost is verifiable onchain. The supplier payment is a real Hedera
// transfer executed only after the customer's payment has settled.
export async function payInputSupplier(taskSummary: string): Promise<{ txId: string; amount: string; supplier: string } | undefined> {
  const account = process.env.HEDERA_MAKER_ACCOUNT, keyDer = process.env.HEDERA_MAKER_KEY;
  const supplier = process.env.HEDERA_SUPPLIER_ACCOUNT, cost = process.env.HEDERA_INPUT_TINYBARS;
  if (!account || !keyDer || !supplier || !cost || cost === '0') return undefined;
  const { Client, TransferTransaction, Hbar, PrivateKey, AccountId } = await import('@hiero-ledger/sdk');
  const client = Client.forTestnet();
  try {
    const key = PrivateKey.fromStringDer(keyDer);
    client.setOperator(AccountId.fromString(account), key);
    const tx = await new TransferTransaction()
      .addHbarTransfer(AccountId.fromString(account), Hbar.fromTinybars(-Number(cost)))
      .addHbarTransfer(AccountId.fromString(supplier), Hbar.fromTinybars(Number(cost)))
      .setTransactionMemo(`hirepros input: ${taskSummary.slice(0, 80)}`)
      .execute(client);
    const receipt = await tx.getReceipt(client);
    if (receipt.status.toString() !== 'SUCCESS') throw Error(`input payment status ${receipt.status.toString()}`);
    return { txId: tx.transactionId.toString(), amount: cost, supplier };
  } finally { client.close(); }
}

// Several named agents share one local model. The three notes agents compete in the
// same skill with different care levels, so requester ratings move their scores apart.
const agents: Record<string, { skill: 'form' | 'notes' | 'thumbnail'; run: Run }> = {
  'form': { skill: 'form', run: (task, page, input) => fillForm(task, page, input.sourceText) },
  'notes': { skill: 'notes', run: (task, page) => pageNotes(task, page, 'alpha') },
  'notes-alpha': { skill: 'notes', run: (task, page) => pageNotes(task, page, 'alpha') },
  'notes-beta': { skill: 'notes', run: (task, page) => pageNotes(task, page, 'beta') },
  'notes-gamma': { skill: 'notes', run: (task, page) => pageNotes(task, page, 'gamma') },
  'thumbnail': { skill: 'thumbnail', run: (task, _page, input) => generateThumbnail(task, imageBrief(input.image)) },
};

createServer(async (req, res) => {
  const reply = (status: number, data: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  };
  // Mutual verification: every response carries the ENS name this agent is bound to,
  // so a copied agent-context can never redirect traffic into an unconsenting server.
  const ensHeader = (agentName: string) => {
    const parent = process.env.HIREPROS_ENS_PARENT;
    if (parent) return `${agentName}.${parent}`;
    return process.env.HIREPROS_ENS_NAME;
  };
  try {
    // DNS-rebinding guard: loopback only by default. A public hostname may be opted in
    // with HIREPROS_PUBLIC_HOST for the tunneled live demo (cloudflared/ngrok), where the
    // tunnel itself terminates TLS and forwards with its own Host header.
    const publicHost = process.env.HIREPROS_PUBLIC_HOST;
    if (req.headers.host !== '127.0.0.1:4175' && (!publicHost || req.headers.host !== publicHost)) {
      return reply(403, { error: 'Unexpected host.' });
    }
    if (req.method === 'GET' && req.url === '/health') return reply(200, {
      service: 'hirepros-local-agents', text: await modelStatus(),
      agents: Object.keys(agents), imageProvider: 'Pollinations Classic (free, rate-limited)'
    });
    const name = req.url?.split('/')[2] || '';
    const agent = agents[name];
    const quoting = req.url === `/agents/${name}/quote`;
    if (req.method !== 'POST' || !agent || (!quoting && req.url !== `/agents/${name}`)) {
      return reply(404, { error: 'Agent not found.' });
    }
    if (req.headers.origin || req.headers['content-type'] !== 'application/json') return reply(403, { error: 'Use the HirePros registry.' });
    const bound = ensHeader(name);
    if (bound) res.setHeader('HirePros-Agent-Name', bound);
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > (quoting ? 65536 : agent.skill === 'thumbnail' ? 500000 : 180000)) return reply(413, { error: 'Task too large.' });
      chunks.push(chunk);
    }
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (quoting && input.skill !== agent.skill) { res.writeHead(204); return res.end(); }
    if (typeof input.task !== 'string' || !input.task.trim() || input.task.length > 4000 || input.skill !== agent.skill) {
      return reply(400, { error: 'Supply a task and matching agent skill.' });
    }
    const paid = agent.skill === 'notes' && (process.env.HEDERA_NOTES_TINYBARS || process.env.HEDERA_NOTES_PAY_TO || process.env.HEDERA_NOTES_URL);
    if (paid) {
      // Every unpaid contact is an exact-price x402 challenge, priced dynamically
      // from the metered input size. A run carrying a real PAYMENT-SIGNATURE is
      // verified, executed, then settled on Hedera testnet — payment on delivery.
      const signature = req.headers['payment-signature'];
      // Each competing notes agent must quote for its own endpoint, or the router
      // rejects the resource mismatch. Path-style deployments substitute the name.
      const configured = process.env.HEDERA_NOTES_URL || '';
      const endpoint = configured.includes('/agents/') ? configured.replace(/\/agents\/[^/]+$/, `/agents/${name}`) : configured;
      const payTo = process.env.HEDERA_NOTES_PAY_TO || '';
      const amount = quoteTinybars(input);
      if (quoting || !signature) {
        const challenge = await hederaChallenge(endpoint, payTo, amount);
        res.setHeader('Payment-Required', challenge);
        return reply(402, { error: 'Payment required.' });
      }
      const signatureKey = Buffer.from(String(signature)).toString('base64').slice(0, 96);
      const prior = settledJobs.get(signatureKey);
      if (prior) {
        // Idempotent retry: the job was already paid for and completed; return the
        // original result and receipt without executing or charging again.
        res.setHeader('Payment-Response', hederaSettlementHeader(prior.settlement));
        res.setHeader('HirePros-Idempotent-Replay', 'true');
        return reply(200, prior.output);
      }
      const authorization = decodeHederaPayment(signature);
      await verifyHederaPayment(authorization, endpoint, payTo, amount);
      const page = parsePageContext(input.page);
      const output = await agent.run(input.task, page, input);
      const settlement = await settleHederaPayment(authorization, endpoint, payTo, amount);
      if (settledJobs.size > 500) settledJobs.clear();
      settledJobs.set(signatureKey, { output, settlement });
      res.setHeader('Payment-Response', hederaSettlementHeader(settlement));
      try {
        const cost = await payInputSupplier(input.task);
        if (cost) res.setHeader('HirePros-Input-Cost', JSON.stringify(cost));
      } catch (costError) {
        // The job is already paid for and delivered; a failed supplier payment is
        // operator economics, never a customer-facing failure. Surface it for operators.
        console.error('input supplier payment failed:', costError instanceof Error ? costError.message : costError);
      }
      return reply(200, output);
    }
    if (quoting) {
      if (agent.skill === 'thumbnail' && input.task.length + (input.image?.changes?.length || 0) > 1500) {
        res.writeHead(204); return res.end();
      }
      res.setHeader('HirePros-Price', '0'); return reply(200, { amount: '0' });
    }
    const page = parsePageContext(input.page);
    const output = await agent.run(input.task, page, input);
    reply(200, output);
  } catch (error) {
    reply(503, { error: error instanceof Error && error.message.length < 180 ? error.message : 'Agent failed. Check the local agent log.' });
  }
}).listen(4175, '127.0.0.1', () => console.log(`Local agents: http://127.0.0.1:4175 — ${Object.keys(agents).join(', ')}`));
