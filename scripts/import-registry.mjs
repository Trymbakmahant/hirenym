// One-time import of a consistent live SQLite backup, never a sandbox.
import { DatabaseSync } from 'node:sqlite';
import { openRegistryDb } from '../dist/apps/registry/postgres.js';

if (!process.argv[2]) throw Error('Usage: npm run db:import -- /path/to/live.sqlite');
const src = new DatabaseSync(process.argv[2], {readOnly:true});
const tables = ['cards','subscriptions','runs','ledger','review_receipts'];
const sql = await openRegistryDb();
try {
  src.exec('BEGIN');
  const names = src.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r=>r.name);
  if (!tables.slice(0,4).every(t=>names.includes(t))) throw Error('Source is not a HirePros registry file.');
  if (src.prepare('SELECT name FROM cards WHERE demo<>0 LIMIT 1').get()) throw Error('Refusing to import demo cards.');
  const counts={};
  await sql.begin(async tx=>{
    await tx`LOCK TABLE hirepros.cards, hirepros.subscriptions, hirepros.runs, hirepros.ledger, hirepros.review_receipts IN EXCLUSIVE MODE`;
    for (const table of tables) {
      if ((await tx`SELECT 1 FROM ${sql('hirepros.'+table)} LIMIT 1`).length) throw Error('Target must be empty. Nothing was imported.');
    }
    for (const table of tables.filter(t=>names.includes(t))) {
      counts[table]=0;
      for (const r of src.prepare(`SELECT * FROM ${table}`).iterate()) {
        if (table==='cards') {r.demo=!!r.demo; r.skills=r.skills ? sql.json(JSON.parse(r.skills)) : null;}
        if (table==='subscriptions') r.active=!!r.active;
        if (table==='runs') r.created_at??=0;
        await tx`INSERT INTO ${sql('hirepros.'+table)} ${sql(r)}`;
        counts[table]++;
      }
    }
  });
  console.log('Committed registry import:',counts);
} finally {src.close();await sql.end();}
