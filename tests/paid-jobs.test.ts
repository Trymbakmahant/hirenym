import assert from 'node:assert/strict';
import test from 'node:test';
import { PaidJobs } from '../services/local-agents/paid-jobs.js';

test('signed transfers with common prefixes are independent; retries stay bound to their job', async () => {
  const jobs = new PaidJobs<number>();
  let runs = 0;
  const run = async () => ++runs;
  const signature = (i: number) => Buffer.from('a'.repeat(128) + i).toString('base64');
  const first = jobs.run(signature(1), 'notes on page A', run);
  await assert.rejects(jobs.run(signature(1), 'notes on page A', run), /in progress/);
  assert.equal(await first, 1);
  assert.equal(await jobs.run(signature(1), 'notes on page A', run), 1);
  await assert.rejects(jobs.run(signature(1), 'notes on page B', run), /different job/);
  assert.equal(await jobs.run(signature(2), 'notes on page B', run), 2);
  assert.equal(runs, 2);
});
