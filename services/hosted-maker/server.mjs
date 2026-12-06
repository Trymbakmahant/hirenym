import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';

const skills = ['research', 'notes', 'thumbnail'];
const ratios = new Map([['16:9', [768, 432]], ['9:16', [432, 768]], ['1:1', [640, 640]]]);

function textResult(skill, page, task, beta) {
  const body = typeof page?.content === 'string' ? page.content.slice(0, 12000) : '';
  // Older extension builds send only metadata for research, not the body.
  const metadata = [page?.description, ...(Array.isArray(page?.headings) ? page.headings.slice(0, 5) : [])]
    .filter(v => typeof v === 'string').map(v => v.slice(0, 240)).join('\n');
  const lines = [...new Set((body || metadata).split(/(?<=[.!?])\s+|\n+/u).map(x => x.trim()).filter(Boolean))];
  if (!lines.length) return 'No readable page text was supplied. Open an article and request a new quote.';
  const terms = [...new Set(task.toLowerCase().match(/\b[a-z]{4,}\b/g) || [])];
  const score = line => terms.filter(t => line.toLowerCase().includes(t)).length + Number(beta && /\d/.test(line));
  const evidence = lines.sort((a,b) => score(b) - score(a)).slice(0, beta ? 5 : 3);
  const heading = skill === 'notes' ? 'Page notes' : body ? 'Evidence from this page' : 'Research from page metadata only';
  const bullets = evidence.map((s,i) => `${skill === 'research' ? `[${i + 1}]` : '-'} ${s.slice(0, beta ? 520 : 280)}`);
  return [heading, ...bullets, ...(skill === 'research' ? ['Scope: excerpts from this page, not independently verified web research.'] : [])].join('\n');
}

async function thumbnail(task, image, beta) {
  const size = ratios.get(image?.ratio ?? '16:9');
  if (!size || image?.reference) throw Error('Unsupported thumbnail input');
  const [w,h] = size;
  const seed = createHash('sha256').update(`${task}\n${String(image?.changes ?? '').slice(0,800)}`).digest();
  const ink = beta ? '#f5f3ed' : '#171612';
  const paper = beta ? '#171612' : '#f5f3ed';
  const accent = `rgb(${seed[0]},${seed[1]},${seed[2]})`;
  // Only numeric geometry and a sanitized caption enter the SVG; no user markup or external resources.
  const title = task.trim().replace(/[^\p{L}\p{N} .,:!?-]/gu, '').slice(0, 32);
  const shape = beta ? `<path d="M0 ${h*.68} L${w*.8} 0 H${w} V${h*.68} Z" fill="${accent}"/>`
    : `<circle cx="${w*.55}" cy="${h*.29}" r="${Math.min(w,h)*.28}" fill="${accent}"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${paper}"/>${shape}
    <g fill="${ink}" font-family="sans-serif"><text x="5%" y="76%" font-size="16">${beta ? 'BETA / FIELD GUIDE' : 'ALPHA / BRIEF'}</text>
    <text x="5%" y="89%" font-size="${Math.round(w*.038)}">${title}</text></g></svg>`;
  return { mimeType: 'image/png', fileName: 'hirepros-thumbnail.png', base64: (await sharp(Buffer.from(svg)).png().toBuffer()).toString('base64') };
}

export function maker(variant, name, host) {
  if (!['alpha','beta'].includes(variant) || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.eth$/.test(name || '')) throw Error('Set MAKER_VARIANT and MAKER_ENS_NAME.');
  if (!host) throw Error('Set RENDER_EXTERNAL_HOSTNAME or HIREPROS_PUBLIC_HOST.');
  let rendering = false;
  return createServer(async (req,res) => {
    const reply = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); };
    if (req.headers.host !== host) return reply(403,{error:'Unexpected host.'});
    res.setHeader('HirePros-Agent-Name',name);
    if (req.method === 'GET' && req.url === '/health') return reply(200,{ name, skills, variant, ready:true });
    const quote = req.url === '/task/quote';
    if (req.method !== 'POST' || (!quote && req.url !== '/task')) return reply(404,{error:'Unknown route.'});
    if (req.headers.origin || req.headers['content-type'] !== 'application/json') return reply(403,{error:'Use the registry.'});
    try {
      const chunks = []; let length = 0;
      for await (const chunk of req) {
        length += chunk.length;
        if (length > 500000) return reply(413,{error:'Brief too large.'});
        chunks.push(chunk);
      }
      const { task, skill, page, image, maker: requested } = JSON.parse(Buffer.concat(chunks).toString());
      if (!skills.includes(skill) || (quote && requested !== name) || (skill === 'thumbnail' && (image?.hasReference || image?.reference))) return reply(quote ? 204 : 422,{error:'Unsupported task.'});
      if (typeof task !== 'string' || !task.trim() || task.length > 4000) return reply(400,{error:'Invalid task.'});
      if (quote) { res.setHeader('HirePros-Price','0'); return reply(200,{amount:'0'}); }
      if (skill !== 'thumbnail') return reply(200,{result:textResult(skill,page,task,variant === 'beta'),fills:[]});
      if (rendering) return reply(429,{error:'Renderer busy.'});
      rendering = true;
      try { return reply(200,{result:'Template thumbnail generated locally.',fills:[],image:await thumbnail(task,image,variant === 'beta')}); }
      finally { rendering = false; }
    } catch { return reply(400,{error:'Invalid task input.'}); }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 4176);
  const host = process.env.HIREPROS_PUBLIC_HOST || process.env.RENDER_EXTERNAL_HOSTNAME;
  maker(process.env.MAKER_VARIANT, process.env.MAKER_ENS_NAME, host || `127.0.0.1:${port}`)
    .listen(port, host ? '0.0.0.0' : '127.0.0.1', () => console.log(`Maker listening on port ${port}`));
}
