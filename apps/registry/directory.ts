import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { templateSkills, type Agent, type Listing } from '../../packages/contracts/tasks.js';

export class Directory {
  constructor(private db: DatabaseSync, readonly demo: boolean, localAgents = false) {
    db.exec(`CREATE TABLE IF NOT EXISTS cards(name TEXT PRIMARY KEY, skill TEXT, endpoint TEXT, demo INTEGER);
      CREATE TABLE IF NOT EXISTS subscriptions(owner TEXT, name TEXT, active INTEGER, PRIMARY KEY(owner,name));
      CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY, owner TEXT, name TEXT, verdict TEXT);`);
    if (demo && localAgents) for (const skill of ['form', 'notes', 'thumbnail'] as const) {
      this.save({ name: `${skill}.local.demo`, skill, demo: true, endpoint: `http://127.0.0.1:4175/agents/${skill}` });
    }
    if (demo && !localAgents) for (const skill of templateSkills) for (const family of ['atlas', 'quill']) {
      this.save({ name: `${skill}.${family}.demo`, skill, demo: true, endpoint: 'http://127.0.0.1:4174/task' });
    }
  }
  save(a: Agent) {
    this.db.prepare('INSERT OR REPLACE INTO cards VALUES(?,?,?,?)').run(a.name, a.skill, a.endpoint, +a.demo);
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
      .map(row => ({ name: String(row.name), endpoint: String(row.endpoint), skill: row.skill as Agent['skill'],
        demo: !!row.demo, managed: row.managedState !== null,
        enabled: row.managedState === null ? !!(row.demo || row.listed) : !!row.managedState,
        completed: Number(row.completed), accepted: Number(row.accepted), rejected: Number(row.rejected) }));
  }
  record(owner: string, name: string) {
    const id = randomUUID();
    this.db.prepare('INSERT INTO runs VALUES(?,?,?,NULL)').run(id, owner, name);
    return id;
  }
  rate(owner: string, id: string, verdict: 'accept'|'reject') {
    return !!this.db.prepare('UPDATE runs SET verdict=? WHERE id=? AND owner=? AND verdict IS NULL')
      .run(verdict, id, owner).changes;
  }
}
