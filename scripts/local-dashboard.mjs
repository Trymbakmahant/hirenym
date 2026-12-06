// Local dashboard against the deployed registry. Serves the static Next.js export
// from landing/out and proxies every /api/* call to the production origin, so the
// UI you are editing locally reads and writes real production data. Dev-only tool.
import { createServer, request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';

const upstream = new URL(process.env.HIREPROS_UPSTREAM || 'https://hirenym.onrender.com');
const webDir = resolve('landing/out');
const port = Number(process.env.PORT || 4400);
const pages = new Map([['/', 'index.html'], ['/dashboard', 'dashboard.html'], ['/privacy', 'privacy.html']]);
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };

createServer(async (req, res) => {
  const localHosts = [`127.0.0.1:${port}`,`localhost:${port}`];
  if (!localHosts.includes(req.headers.host)) { res.writeHead(403); return res.end('Unexpected local host.'); }
  const path = new URL(req.url || '/', 'http://local').pathname;
  if (path.startsWith('/api/')) {
    if (!['GET','HEAD'].includes(req.method) && req.headers.origin !== `http://${req.headers.host}`) {
      res.writeHead(403); return res.end('Use the local HirePros dashboard.');
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const send = upstream.protocol === 'https:' ? httpsRequest : httpRequest;
    const proxy = send({ hostname: upstream.hostname, port: upstream.port || 443, path: req.url, method: req.method,
      headers: { ...req.headers, host: upstream.host, ...(req.headers.origin===`http://${req.headers.host}` && {origin:upstream.origin}) } }, up => {
      const headers = { ...up.headers };
      // localhost is a secure context; strip Secure so http://localhost can keep the session cookie.
      if (headers['set-cookie']) headers['set-cookie'] = headers['set-cookie'].map(c => c.replace(/;\s*Secure/gi, ''));
      res.writeHead(up.statusCode || 502, headers);
      up.pipe(res);
    });
    proxy.on('error', () => { res.writeHead(502); res.end(JSON.stringify({ error: 'Production registry unreachable.' })); });
    proxy.end(Buffer.concat(chunks));
    return;
  }
  let file;
  if (path.startsWith('/_next/static/')) file = resolve(webDir, path.slice(1));
  else { const page = pages.get(path.replace(/\/$/, '') || '/'); file = page && resolve(webDir, page); }
  if (!file || !file.startsWith(webDir + sep)) { res.writeHead(404); return res.end('Not found.'); }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': mime[extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end('Not found.'); }
}).listen(port, '127.0.0.1', () => console.log(`Local dashboard → ${upstream.origin}: http://127.0.0.1:${port}/dashboard`));
