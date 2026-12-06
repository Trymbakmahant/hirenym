import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import {
  templateSkills,
  type Agent,
  type LedgerEntry,
  type Listing,
  type RunRecord,
} from '../../packages/contracts/tasks.js';

export interface RunMeta {
  channel?: 'extension' | 'console';
  quote?: string;
  latencyMs?: number;
}

export interface NewLedgerEntry {
  direction: 'revenue' | 'cost';
  agentName: string;
  amountTinybars: string;
  counterparty: string;
  purpose: string;
  txId: string;
}

export class Directory {
  constructor(private db: DatabaseSync, readonly demo: boolean, localAgents = false) {
    db.exec(`CREATE TABLE IF NOT EXISTS cards(name TEXT PRIMARY KEY, skill TEXT, endpoint TEXT, demo INTEGER, pay_to TEXT);
      CREATE TABLE IF NOT EXISTS subscriptions(owner TEXT, name TEXT, active INTEGER, PRIMARY KEY(owner,name));
      CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY, owner TEXT, name TEXT, verdict TEXT, channel TEXT, quote TEXT, latency_ms INTEGER, created_at INTEGER);
      CREATE TABLE IF NOT EXISTS ledger(id TEXT PRIMARY KEY, created_at INTEGER, direction TEXT, agent_name TEXT, amount_tinybars TEXT, asset TEXT, network TEXT, counterparty TEXT, purpose TEXT, tx_id TEXT);`);
    this.ensureColumns();
    if (demo && localAgents) {
      for (const skill of ['form', 'thumbnail'] as const) {
        this.save({ name: `${skill}.local.demo`, skill, demo: true, endpoint: `http://127.0.0.1:4175/agents/${skill}` });
      }
      // Three competing notes agents on one shared model; ratings separate them over time.
      this.db.prepare("DELETE FROM cards WHERE name='notes.local.demo' AND demo=1").run();
      for (const variant of ['alpha', 'beta', 'gamma'] as const) {
        this.save({ name: `notes-${variant}.local.demo`, skill: 'notes', demo: true, endpoint: `http://127.0.0.1:4175/agents/notes-${variant}`,
          ...(process.env.HEDERA_NOTES_PAY_TO ? { payTo: process.env.HEDERA_NOTES_PAY_TO } : {}) });
      }
    }
    if (demo && !localAgents) for (const skill of templateSkills) for (const family of ['atlas', 'quill']) {
      this.save({ name: `${skill}.${family}.demo`, skill, demo: true, endpoint: 'http://127.0.0.1:4174/task' });
    }
  }
  private ensureColumns() {
    const cardCols = (this.db.prepare('PRAGMA table_info(cards)').all() as { name: string }[]).map(c => c.name);
    if (!cardCols.includes('pay_to')) this.db.exec('ALTER TABLE cards ADD COLUMN pay_to TEXT;');
    if (!cardCols.includes('skills')) this.db.exec('ALTER TABLE cards ADD COLUMN skills TEXT;');
    const runCols = (this.db.prepare('PRAGMA table_info(runs)').all() as { name: string }[]).map(c => c.name);
    for (const [col, type] of [['channel', 'TEXT'], ['quote', 'TEXT'], ['latency_ms', 'INTEGER'], ['created_at', 'INTEGER']] as const) {
      if (!runCols.includes(col)) this.db.exec(`ALTER TABLE runs ADD COLUMN ${col} ${type};`);
    }
  }
  save(a: Agent) {
    this.db.prepare('INSERT OR REPLACE INTO cards(name, skill, endpoint, demo, pay_to, skills) VALUES(?,?,?,?,?,?)')
      .run(a.name, a.skill, a.endpoint, +a.demo, a.payTo ?? null, a.skills ? JSON.stringify(a.skills) : null);
  }
  manage(owner: string, name: string, active: boolean) {
    this.db.prepare('INSERT OR REPLACE INTO subscriptions VALUES(?,?,?)').run(owner, name, +active);
  }
  list(owner: string): Listing[] {
    return this.db.prepare(`SELECT c.*, s.active AS managedState,
        EXISTS(SELECT 1 FROM subscriptions WHERE name=c.name AND active=1) AS listed,
        COUNT(r.id) AS completed, COUNT(CASE WHEN verdict='accept' THEN 1 END) AS accepted,
        COUNT(CASE WHEN verdict='reject' THEN 1 END) AS rejected
      FROM cards c LEFT JOIN subscriptions s ON s.name=c.name AND s.owner=?
      LEFT JOIN runs r ON r.name=c.name GROUP BY c.name ORDER BY c.name`).all(owner)
      .filter(row => row.demo || row.listed || row.managedState !== null)
      .map(row => ({
        name: String(row.name),
        endpoint: String(row.endpoint),
        skill: row.skill as Agent['skill'],
        ...(row.skills ? { skills: JSON.parse(String(row.skills)) as Agent['skills'] } : {}),
        demo: !!row.demo,
        ...(row.pay_to ? { payTo: String(row.pay_to) } : {}),
        managed: row.managedState !== null,
        enabled: row.managedState === null ? !!(row.demo || row.listed) : !!row.managedState,
        completed: Number(row.completed),
        accepted: Number(row.accepted),
        rejected: Number(row.rejected),
      }));
  }
  record(owner: string, name: string, meta?: RunMeta) {
    const id = randomUUID();
    this.db.prepare('INSERT INTO runs(id, owner, name, verdict, channel, quote, latency_ms, created_at) VALUES(?,?,?,NULL,?,?,?,?)')
      .run(
        id,
        owner,
        name,
        meta?.channel ?? 'console',
        meta?.quote ?? 'Free / request',
        typeof meta?.latencyMs === 'number' ? Math.max(0, Math.round(meta.latencyMs)) : null,
        Date.now(),
      );
    return id;
  }
  rate(owner: string, id: string, verdict: 'accept'|'reject') {
    return !!this.db.prepare('UPDATE runs SET verdict=? WHERE id=? AND owner=? AND verdict IS NULL')
      .run(verdict, id, owner).changes;
  }
  recentRuns(limit = 25): RunRecord[] {
    const rows = this.db.prepare(`SELECT r.id, r.name, c.skill, r.verdict, r.channel, r.quote, r.latency_ms, r.created_at
      FROM runs r JOIN cards c ON c.name = r.name
      ORDER BY COALESCE(r.created_at, 0) DESC, r.rowid DESC LIMIT ?`).all(limit);
    return rows.map(row => ({
      id: String(row.id),
      name: String(row.name),
      skill: row.skill as Agent['skill'],
      verdict: row.verdict === 'accept' || row.verdict === 'reject' ? row.verdict : null,
      channel: row.channel === 'extension' ? 'extension' : 'console',
      quote: typeof row.quote === 'string' && row.quote ? row.quote : 'Free / request',
      latencyMs: typeof row.latency_ms === 'number' ? row.latency_ms : null,
      createdAt: typeof row.created_at === 'number' ? row.created_at : 0,
    }));
  }
  hasLedgerTx(direction: NewLedgerEntry['direction'], txId: string) {
    return !!this.db.prepare('SELECT 1 FROM ledger WHERE direction=? AND tx_id=? LIMIT 1').get(direction, txId);
  }
  addLedgerEntry(entry: NewLedgerEntry): LedgerEntry | undefined {
    if (this.hasLedgerTx(entry.direction,entry.txId)) return undefined;
    const record: LedgerEntry = {
      id: randomUUID(),
      createdAt: Date.now(),
      direction: entry.direction,
      agentName: entry.agentName,
      amountTinybars: entry.amountTinybars,
      asset: '0.0.0',
      network: 'hedera:testnet',
      counterparty: entry.counterparty,
      purpose: entry.purpose,
      txId: entry.txId,
    };
    this.db.prepare(`INSERT INTO ledger(id, created_at, direction, agent_name, amount_tinybars, asset, network, counterparty, purpose, tx_id)
      VALUES(?,?,?,?,?,?,?,?,?,?)`).run(
      record.id, record.createdAt, record.direction, record.agentName, record.amountTinybars,
      record.asset, record.network, record.counterparty, record.purpose, record.txId,
    );
    return record;
  }
  listLedger(limit = 50): LedgerEntry[] {
    const rows = this.db.prepare(`SELECT * FROM ledger ORDER BY created_at DESC, rowid DESC LIMIT ?`).all(limit);
    return rows.map(row => ({
      id: String(row.id),
      createdAt: Number(row.created_at),
      direction: row.direction === 'cost' ? 'cost' : 'revenue',
      agentName: String(row.agent_name),
      amountTinybars: String(row.amount_tinybars),
      asset: String(row.asset),
      network: String(row.network),
      counterparty: String(row.counterparty),
      purpose: String(row.purpose),
      txId: String(row.tx_id),
    }));
  }
}
