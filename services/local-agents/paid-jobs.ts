import { createHash } from 'node:crypto';

const digest = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');

export class PaidJobs<T> {
  private readonly pending = new Set<string>();
  private readonly completed = new Map<string, { job: string; result: T }>();

  async run(transaction: unknown, jobDescription: string, work: () => Promise<T>): Promise<T> {
    if (typeof transaction !== 'string' || !transaction) throw Error('Missing signed transaction.');
    const key = digest(Buffer.from(transaction, 'base64'));
    const job = digest(jobDescription);
    const prior = this.completed.get(key);
    if (prior) {
      if (prior.job !== job) throw Error('Payment already used for a different job.');
      return prior.result;
    }
    if (this.pending.has(key)) throw Error('Payment in progress. Retry after completion.');
    this.pending.add(key);
    try {
      const result = await work();
      if (this.completed.size >= 500) this.completed.delete(this.completed.keys().next().value!);
      this.completed.set(key, { job, result });
      return result;
    } finally {
      this.pending.delete(key);
    }
  }
}
