import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { isSkill } from '../../packages/contracts/tasks.js';

const page = readFileSync(new URL('./draft.html', import.meta.url));
const script = readFileSync(new URL('./draft.js', import.meta.url));
createServer(async (req, res) => {
  if (req.method === 'POST' && req.url === '/task') {
    try {
      let body = '';
      for await (const chunk of req) { body += chunk; if (Buffer.byteLength(body) > 32768) throw Error(); }
      const { task, skill } = JSON.parse(body);
      if (!isSkill(skill) || typeof task !== 'string' || !task.trim() || task.length > 4000) throw Error();
      const result = skill === 'email' ? `Subject: ${task.slice(0, 64)}\n\nHi,\n\nI wanted to follow up about ${task}.\n\nBest regards`
        : skill === 'video' ? `Title: ${task.split(/\s+/).slice(0, 9).join(' ')}\n\nDescription: In this video: ${task}\n\nThumbnail: one subject with a short, high-contrast headline.`
        : `Research brief: ${task}\n\n1. Identify the primary source.\n2. Compare the claim against independent evidence.\n3. Separate confirmed facts from assumptions.`;
      res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ result }));
    } catch { res.writeHead(400); return res.end('Invalid task.'); }
  }
  if (req.method === 'GET' && req.url === '/draft.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript' });
    return res.end(script);
  }
  if (req.method !== 'GET' || req.url !== '/') {
    res.writeHead(404); return res.end();
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(page);
}).listen(4174, '127.0.0.1', () => console.log('Maker: http://127.0.0.1:4174'));
