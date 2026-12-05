import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, writeFile, unlink } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createServer as portProbe } from 'node:net';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const statePath = resolve('.data/local-stack.json'), logPath = resolve('.data/local-agents.log');
const control = 'http://127.0.0.1:4176';
const services = [
  { name: 'agents', port: 4175, file: '../services/local-agents/server.js', args: [], health: '/health' },
  { name: 'registry', port: 4173, file: '../apps/registry/server.js', args: ['--demo', '--local-agents'], health: '/api/dashboard' },
  { name: 'maker', port: 4174, file: '../services/example-maker/server.js', args: [], health: '/' }
];
async function state(): Promise<{ token: string } | undefined> {
  try { return JSON.parse(await readFile(statePath, 'utf8')); } catch { return undefined; }
}
async function health() {
  try {
    const saved = await state();
    if (!saved) return undefined;
    const response = await fetch(`${control}/health`, { headers: { 'X-HireNym-Token': saved.token }, signal: AbortSignal.timeout(1500) });
    return response.ok ? await response.json() as { service: string; ready: boolean } : undefined;
  } catch { return undefined; }
}
async function requireFree(port: number) {
  await new Promise<void>((resolve, reject) => {
    const probe = portProbe();
    probe.once('error', () => reject(Error(`Port ${port} is occupied. Stop its existing dev server before starting the agent stack.`)));
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolve()));
  });
}
async function serve() {
  const token = randomUUID(), children: ChildProcess[] = [];
  let stopping = false;
  async function stop() {
    if (stopping) return;
    stopping = true;
    server.close();
    for (const child of children) child.kill('SIGTERM');
    await unlink(statePath).catch(() => undefined);
    // Only children created by this supervisor are stopped.
    setTimeout(() => { for (const child of children) if (child.exitCode === null) child.kill('SIGKILL'); process.exit(0); }, 1000);
  }
  const server = createServer(async (req, res) => {
    if (req.headers.host !== '127.0.0.1:4176' || req.headers['x-hirenym-token'] !== token) {
      res.writeHead(403); res.end(); return;
    }
    if (req.method === 'POST' && req.url === '/stop') {
      res.writeHead(200); res.end('Stopping HirePros agents.'); void stop(); return;
    }
    if (req.method !== 'GET' || req.url !== '/health') { res.writeHead(404); res.end(); return; }
    const ready = await Promise.all(services.map(async service => {
      try { return (await fetch(`http://127.0.0.1:${service.port}${service.health}`, { signal: AbortSignal.timeout(1000) })).ok; }
      catch { return false; }
    }));
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ service: 'hirepros-agent-stack', ready: ready.every(Boolean) }));
  });
  server.on('error', error => { console.error(error.message); void stop(); });
  server.listen(4176, '127.0.0.1', async () => {
    await writeFile(statePath, JSON.stringify({ token, pid: process.pid }), { mode: 0o600 });
    for (const service of services) {
      const env = { ...process.env };
      // The local stack deliberately uses its isolated database and fixed local ports.
      if (service.name === 'registry') {
        env.PORT = '4173'; env.PUBLIC_ORIGIN = 'http://127.0.0.1:4173'; env.DB_PATH = resolve('.data/local-agents.sqlite');
      }
      const child = spawn(process.execPath, [fileURLToPath(new URL(service.file, import.meta.url)), ...service.args], { stdio: 'inherit', env });
      children.push(child);
      child.once('error', error => { console.error(`${service.name}: ${error.message}`); void stop(); });
      child.once('exit', code => { if (!stopping) { console.error(`${service.name} exited (${code}). Stopping stack.`); void stop(); } });
    }
  });
  process.on('SIGTERM', () => void stop());
  process.on('SIGINT', () => void stop());
}
async function main() {
  const command = process.argv[2] || 'status';
  if (command === 'serve') { await serve(); return; }
  if (command === 'down') {
    const current = await health(), saved = await state();
    if (!current || !saved) { console.log('HirePros agent stack is not running.'); return; }
    const response = await fetch(`${control}/stop`, { method: 'POST', headers: { 'X-HireNym-Token': saved.token } });
    if (!response.ok) throw Error('Could not stop the HirePros agent stack.');
    console.log('Stopped HirePros agent services. Ollama was left running.'); return;
  }
  if (command === 'status') {
    const current = await health();
    if (!current) { console.log('HirePros agent stack is not running.'); return; }
    console.log(current.ready ? 'HirePros agent services are running.' : 'HirePros agent services are starting.');
    const response = await fetch('http://127.0.0.1:4175/health', { signal: AbortSignal.timeout(5000) });
    console.log(JSON.stringify(await response.json(), null, 2)); return;
  }
  if (command !== 'up') throw Error('Use agents:up, agents:down or agents:status.');
  if (await health()) { console.log('HirePros agent stack is already running.'); return; }
  for (const port of [4173, 4174, 4175, 4176]) await requireFree(port);
  await mkdir('.data', { recursive: true });
  const log = await open(logPath, 'a');
  const daemon = spawn(process.execPath, [fileURLToPath(import.meta.url), 'serve'], {
    detached: true, stdio: ['ignore', log.fd, log.fd], env: process.env
  });
  daemon.unref(); await log.close();
  for (let attempt = 0; attempt < 40; attempt++) {
    if ((await health())?.ready) {
      console.log(`Background agents started.\nDashboard: http://127.0.0.1:4173/dashboard\nDemo: http://127.0.0.1:4174\nLogs: ${logPath}\nCheck model readiness: npm run agents:status`);
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw Error(`Agent stack did not become ready. Check ${logPath}`);
}
void main().catch(error => { console.error(error instanceof Error ? error.message : 'Could not manage local agents.'); process.exitCode = 1; });
