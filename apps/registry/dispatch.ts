import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import ipaddr from 'ipaddr.js';
import type { Agent } from '../../packages/contracts/tasks.js';

export function publicIP(address: string) {
  return ipaddr.process(address).range() === 'unicast';
}
export async function dispatch(agent: Agent, task: string): Promise<string> {
  const payload = JSON.stringify({ task, skill: agent.skill });
  let raw: string;
  if (agent.demo) {
    // This origin is selected by our server, never from ENS or request input.
    const res = await fetch('http://127.0.0.1:4174/task', { method: 'POST', body: payload,
      headers: { 'Content-Type': 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw Error('Start the local maker service and try again.');
    raw = await res.text();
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
        method: 'POST', agent: false, signal: AbortSignal.timeout(12000),
        headers: { Host: url.host, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
      }, res => {
        if (res.statusCode !== 200) { res.destroy(); reject(Error('Maker declined the task.')); return; }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('error', reject);
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > 32768) { res.destroy(Error('Maker response too large.')); return; }
          chunks.push(chunk);
        });
        res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      });
      req.on('error', reject);
      req.end(payload);
    });
  }
  const result = JSON.parse(raw)?.result;
  if (typeof result !== 'string' || !result.trim() || result.length > 16000) throw Error('Invalid maker result.');
  return result;
}
