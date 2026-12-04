import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import ipaddr from 'ipaddr.js';
import type { Agent, TaskResult } from '../../packages/contracts/tasks.js';
import { legacyFills, validateFills, type PageContext } from '../../packages/contracts/page.js';
import { parseImageArtifact } from '../../packages/contracts/image.js';

export function publicIP(address: string) {
  return ipaddr.process(address).range() === 'unicast';
}
export async function dispatch(agent: Agent, task: string, page?: PageContext): Promise<TaskResult> {
  const payload = JSON.stringify({ task, skill: agent.skill, page });
  const maxBytes = agent.skill === 'thumbnail' ? 3_000_000 : 32768;
  let raw: string;
  if (agent.demo) {
    // Explicitly allow only the developer-controlled local services.
    const local = ['form', 'notes', 'thumbnail'].includes(agent.skill) && agent.endpoint === `http://127.0.0.1:4175/agents/${agent.skill}`;
    if (!local && agent.endpoint !== 'http://127.0.0.1:4174/task') throw Error('Unknown local maker destination.');
    const res = await fetch(agent.endpoint, { method: 'POST', body: payload,
      headers: { 'Content-Type': 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(local ? 180000 : 8000) });
    if (!res.ok) {
      const error = await res.json().catch(() => ({})) as { error?: unknown };
      throw Error(typeof error.error === 'string' && error.error.length < 180 ? error.error : 'Start the local maker service and try again.');
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (!res.body) throw Error('Maker returned no result.');
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > maxBytes) throw Error('Maker response too large.');
      chunks.push(chunk);
    }
    raw = Buffer.concat(chunks).toString('utf8');
  } else {
    const url = new URL(agent.endpoint);
    if (url.protocol !== 'https:' || (url.port && url.port !== '443')) throw Error('Maker must use public HTTPS on port 443.');
    const host = url.hostname.replace(/^\[|\]$/g, '');
    const answers = await lookup(host, { all: true });
    if (!answers.length || answers.some(a => !publicIP(a.address))) throw Error('Maker destination is not public.');
    const { address, family } = answers[0];
    // Connect to the vetted IP; preserve the hostname for TLS verification and HTTP.
    raw = await new Promise<string>((resolve, reject) => {
      const req = request({ hostname: address, family, servername: host, path: url.pathname,
        method: 'POST', agent: false, signal: AbortSignal.timeout(180000),
        headers: { Host: url.host, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
      }, res => {
        if (res.statusCode !== 200) { res.destroy(); reject(Error('Maker declined the task.')); return; }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('error', reject);
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes) { res.destroy(Error('Maker response too large.')); return; }
          chunks.push(chunk);
        });
        res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      });
      req.on('error', reject);
      req.end(payload);
    });
  }
  const parsed = JSON.parse(raw);
  const result = typeof parsed?.result === 'string' ? parsed.result : typeof parsed?.text === 'string' ? parsed.text : '';
  if (!result.trim() || result.length > 16000) throw Error('Invalid maker result.');
  const fields: Record<string, string> = {};
  if (parsed?.fields && typeof parsed.fields === 'object') {
    for (const [key, value] of Object.entries(parsed.fields)) {
      if (['title', 'description', 'subject', 'body'].includes(key) && typeof value === 'string' && value.length <= 8000) {
        fields[key] = value;
      }
    }
  }
  return { result, fields: Object.keys(fields).length ? fields : undefined,
    image: agent.skill === 'thumbnail' ? parseImageArtifact(parsed.image) : undefined,
    fills: page ? (parsed.fills === undefined ? legacyFills(result, fields, page) : validateFills(parsed.fills, page)) : undefined };
}
