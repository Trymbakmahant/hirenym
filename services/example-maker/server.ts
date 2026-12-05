import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { isSkill } from '../../packages/contracts/tasks.js';
import { parsePageContext, type FieldFill } from '../../packages/contracts/page.js';

const page = readFileSync(new URL('./draft.html', import.meta.url));
const script = readFileSync(new URL('./draft.js', import.meta.url));
createServer(async (req, res) => {
  if (req.method === 'POST' && (req.url === '/task' || req.url === '/task/quote')) {
    try {
      let body = '';
      for await (const chunk of req) { body += chunk; if (Buffer.byteLength(body) > 65536) throw Error(); }
      const { task, skill, page: rawPage, maker } = JSON.parse(body);
      if (!isSkill(skill) || typeof task !== 'string' || !task.trim() || task.length > 4000) throw Error();
      if (req.url === '/task/quote') {
        if (![`${skill}.atlas.demo`, `${skill}.quill.demo`].includes(maker)) { res.writeHead(204); return res.end(); }
        res.writeHead(200, { 'HirePros-Price': '0' }); return res.end();
      }
      const page = parsePageContext(rawPage);
      const fields = skill === 'email'
        ? { subject: `Following up: ${task.slice(0, 60)}`, body: `Hi,\n\nI wanted to follow up about ${task}.\n\nBest regards` }
        : skill === 'video'
        ? { title: task.split(/\s+/).slice(0, 9).join(' '), description: `In this video: ${task}\n\nThumbnail: one subject with a short, high-contrast headline.` }
        : undefined;
      const result = skill === 'email' ? `${fields!.subject}\n\n${fields!.body}`
        : skill === 'video' ? `${fields!.title}\n\n${fields!.description}`
        : `Research brief: ${task}\n\n1. Identify the primary source.\n2. Compare the claim against independent evidence.\n3. Separate confirmed facts from assumptions.`;
      // This free maker demonstrates the schema with templates. A model-backed maker
      // uses page labels/help/constraints as context and returns the same field IDs.
      const fills: FieldFill[] | undefined = page?.fields.flatMap(field => {
        let value: string;
        if (field.kind === 'select') {
          const option = field.options?.find(option => option.value && (
            task.toLowerCase().includes(option.label.toLowerCase())
            || task.toLowerCase().includes(option.value.toLowerCase())
          ));
          if (!option) return [];
          value = option.value;
        } else {
          const title = fields?.title ?? fields?.subject ?? task.split(/\s+/).slice(0, 9).join(' ');
          const body = fields?.description ?? fields?.body ?? result;
          value = ['title', 'subject'].includes(field.role) ? title
            : ['description', 'body'].includes(field.role) ? body
            : field.kind === 'text' ? `${field.label}: ${task}`
            : `${field.label}\n\n${body}`;
          value = value.slice(0, field.maxLength ?? 8000);
        }
        return [{ fieldId: field.id, value }];
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ result, fields, fills }));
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
