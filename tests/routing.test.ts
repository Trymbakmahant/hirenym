import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { Directory } from '../apps/registry/directory.js';
import { publicIP } from '../apps/registry/dispatch.js';
import { classify, selectAgent } from '../packages/contracts/tasks.js';
import { taskAgent } from '../sponsors/ensv2.js';

test('only completed requester votes affect ranking; personal pause does not change another workspace', () => {
  const db = new DatabaseSync(':memory:');
  const dir = new Directory(db, true);
  const best = (owner:string) => selectAgent(dir.list(owner), classify('draft a reply'))!.name;
  const first = best('a'), id = dir.record('a', first);
  assert.equal(dir.rate('b', id, 'reject'), false);
  assert.equal(dir.rate('a', id, 'reject'), true);
  assert.equal(dir.rate('a', id, 'accept'), false);
  const second = best('a');
  assert.notEqual(second, first);
  dir.manage('a', second, false);
  assert.equal(best('a'), first);
  assert.equal(best('b'), second);
  db.close();
});

test('task metadata cannot silently override the published web origin', () => {
  const card = {name:'maker.eth',network:'sepolia' as const,endpoint:'https://maker.example/',context:''};
  const context = (taskPath:string) => JSON.stringify({hirenym:{skill:'email',taskPath}});
  assert.equal(taskAgent({...card,context:context('/task')}).endpoint, 'https://maker.example/task');
  assert.throws(() => taskAgent({...card,context:context('//other.example/task')}));
  for (const ip of ['127.0.0.1','10.1.2.3','169.254.169.254','::1','::ffff:127.0.0.1']) assert.equal(publicIP(ip),false);
});
