import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import type { Agent, LedgerEntry, Listing, RunRecord } from '../../packages/contracts/tasks.js';
import type { NewLedgerEntry, RunMeta } from './directory.js';
import type { Hex } from 'viem';

export async function openRegistryDb(url = process.env.DATABASE_URL) {
  if (!url) throw Error('Live registry requires DATABASE_URL (Supabase Postgres session-pooler connection string).');
  let parsed: URL;
  try { parsed = new URL(url); } catch { throw Error('Invalid DATABASE_URL. Encode special characters in the password.'); }
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) throw Error('DATABASE_URL must be a Postgres connection string, not a Supabase API URL.');
  const local = ['localhost','127.0.0.1','[::1]'].includes(parsed.hostname);
  // Do not allow connection string options to downgrade certificate verification.
  for (const key of [...parsed.searchParams.keys()]) if (key.startsWith('ssl')) parsed.searchParams.delete(key);
  const sql = postgres(parsed.href, { ssl: local ? false : { rejectUnauthorized: true }, prepare: false, max: 4, connect_timeout: 10 });
  try {
    await sql.begin(async tx => {
      await tx.file('supabase/migrations/20261206000000_hirepros_registry.sql').simple();
    });
    return sql;
  } catch (error) {
    await sql.end({ timeout: 1 });
    const cause = error instanceof Error ? error.message : String(error);
    // Surface the real failure in the operator log; the connection string itself is never printed.
    throw Error(`Cannot initialize registry Postgres for host ${parsed.hostname}: ${cause}`);
  }
}

export class PgDirectory {
  constructor(private sql: postgres.Sql) {}
  async save(a:Agent) {
    if (a.demo) throw Error('Cannot save sandbox agents in the live directory.');
    await this.sql`INSERT INTO hirepros.cards(name,skill,endpoint,pay_to,skills) VALUES
      (${a.name},${a.skill},${a.endpoint},${a.payTo ?? null},${a.skills ? this.sql.json(a.skills) : null})
      ON CONFLICT(name) DO UPDATE SET skill=excluded.skill,endpoint=excluded.endpoint,pay_to=excluded.pay_to,skills=excluded.skills`;
  }
  async manage(owner:string,name:string,active:boolean) {
    await this.sql`INSERT INTO hirepros.subscriptions VALUES(${owner},${name},${active}) ON CONFLICT(owner,name) DO UPDATE SET active=excluded.active`;
  }
  async list(owner:string):Promise<Listing[]> {
    const rows = await this.sql`SELECT c.*, s.active AS managed_state, count(r.id)::integer AS completed,
      count(*) FILTER(WHERE r.verdict='accept')::integer AS accepted,count(*) FILTER(WHERE r.verdict='reject')::integer AS rejected
      FROM hirepros.cards c LEFT JOIN hirepros.subscriptions s ON s.name=c.name AND s.owner=${owner}
      LEFT JOIN hirepros.runs r ON r.name=c.name WHERE s.owner IS NOT NULL OR EXISTS
      (SELECT 1 FROM hirepros.subscriptions t WHERE t.name=c.name AND t.active)
      GROUP BY c.name,s.active ORDER BY c.name`;
    return rows.map(r=>({name:r.name,skill:r.skill,endpoint:r.endpoint,demo:false,...(r.skills && {skills:r.skills}),...(r.pay_to && {payTo:r.pay_to}),
      managed:r.managed_state!==null,enabled:r.managed_state??true,completed:r.completed,accepted:r.accepted,rejected:r.rejected}));
  }
  async record(owner:string,name:string,m:RunMeta={}) {
    const id = randomUUID();
    await this.sql`INSERT INTO hirepros.runs(id,owner,name,channel,quote,latency_ms,created_at) VALUES
      (${id},${owner},${name},${m.channel??'console'},${m.quote??'Free / request'},${m.latencyMs??null},${Date.now()})`;
    return id;
  }
  async rate(owner:string,id:string,verdict:'accept'|'reject') {
    return (await this.sql`UPDATE hirepros.runs SET verdict=${verdict} WHERE owner=${owner} AND id=${id} AND verdict IS NULL`).count>0;
  }
  async recentRuns(limit=25):Promise<RunRecord[]> {
    const rows=await this.sql`SELECT r.*,c.skill FROM hirepros.runs r JOIN hirepros.cards c ON c.name=r.name ORDER BY created_at DESC,id DESC LIMIT ${limit}`;
    return rows.map(r=>({id:r.id,name:r.name,skill:r.skill,verdict:r.verdict,channel:r.channel??'console',quote:r.quote??'Free / request',latencyMs:r.latency_ms,createdAt:Number(r.created_at)}));
  }
  async addLedgerEntry(e:NewLedgerEntry):Promise<LedgerEntry|undefined> {
    const entry:LedgerEntry={...e,id:randomUUID(),createdAt:Date.now(),asset:'0.0.0',network:'hedera:testnet'};
    const inserted=await this.sql`INSERT INTO hirepros.ledger VALUES(${entry.id},${entry.createdAt},${e.direction},${e.agentName},${e.amountTinybars},${entry.asset},${entry.network},${e.counterparty},${e.purpose},${e.txId}) ON CONFLICT(direction,tx_id) DO NOTHING`;
    return inserted.count ? entry : undefined;
  }
  async listLedger(limit=50):Promise<LedgerEntry[]> {
    const rows=await this.sql`SELECT * FROM hirepros.ledger ORDER BY created_at DESC,id DESC LIMIT ${limit}`;
    return rows.map(r=>({id:r.id,createdAt:Number(r.created_at),direction:r.direction,agentName:r.agent_name,amountTinybars:r.amount_tinybars,
      asset:r.asset,network:r.network,counterparty:r.counterparty,purpose:r.purpose,txId:r.tx_id}));
  }
  async insertReceipt(hash:string,job:Hex,name:string) {
    await this.sql`INSERT INTO hirepros.review_receipts(secret_hash,job,name) VALUES(${hash},${job},${name})`;
  }
  async bindReceipt(hash:string,buyer:string) {
    const [row]=await this.sql<{job:Hex;name:string}[]>`UPDATE hirepros.review_receipts SET buyer=${buyer}
      WHERE secret_hash=${hash} AND (buyer IS NULL OR buyer=${buyer}) RETURNING job,name`;
    return row;
  }
}
