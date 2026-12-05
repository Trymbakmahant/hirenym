import { randomInt } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import sharp from 'sharp';
import { ratios, type ImageBrief } from '../../packages/contracts/image.js';
import type { TaskResult } from '../../packages/contracts/tasks.js';
import { generateJson } from './ollama.js';

let generating = false;
function retrySeconds(response: Response): number {
  const hint = response.headers.get('retry-after')?.trim();
  if (hint && /^\d+$/.test(hint)) return Number(hint);
  const date = hint ? Date.parse(hint) : NaN;
  return Number.isFinite(date) ? Math.max(0, Math.ceil((date - Date.now()) / 1000)) : 45;
}

async function editReference(image: ImageBrief, task: string): Promise<TaskResult> {
  const [width, height] = ratios[image.ratio];
  const operations = ['grayscale','brighten','darken','vivid','soften','sharpen','mirror','unsupported'];
  const plan = await generateJson('Choose edits for an existing reference image from the allowed operations. '
    + 'Center cropping to the requested aspect ratio is automatic. For just a resize/crop use no operations. '
    + 'If asked to invent, add or remove objects or do an unsupported edit, include unsupported.',
    { request: task, changes: image.changes, ratio: image.ratio },
    { type: 'object', required: ['operations'], properties: { operations: { type: 'array', items: { type: 'string', enum: operations } } } }
  ) as { operations?: unknown };
  if (!Array.isArray(plan?.operations) || plan.operations.some(op => !operations.includes(op) || op === 'unsupported'))
    throw Error('Local reference edits support cropping, color, brightness, softening, sharpening and mirroring only.');
  let render = sharp(Buffer.from(image.reference!.base64, 'base64'), { limitInputPixels: 40000000 }).rotate().resize(width, height, { fit: 'cover' });
  const ops = new Set(plan.operations);
  if (ops.has('mirror')) render = render.flop();
  if (ops.has('grayscale')) render = render.grayscale();
  if (ops.has('soften')) render = render.blur(1.5);
  if (ops.has('sharpen')) render = render.sharpen();
  const bytes = await render.modulate({ brightness: ops.has('brighten') ? 1.2 : ops.has('darken') ? 0.8 : 1,
    saturation: ops.has('vivid') ? 1.4 : 1 }).jpeg({ quality: 88 }).toBuffer();
  return { result: `Edited your reference locally at ${width}x${height}.`, fills: [],
    image: { fileName: 'hirepros-thumbnail.jpg', mimeType: 'image/jpeg', base64: bytes.toString('base64') } };
}
export async function generateThumbnail(task: string, image?: ImageBrief): Promise<TaskResult> {
  if (generating) throw Error('An image is already generating. Wait for it to finish.');
  if (task.length + (image?.changes.length || 0) > 1500) throw Error('Keep the image prompt and changes under 1500 characters combined.');
  generating = true;
  try {
    // Classic is anonymous, public-cache, best-effort and rate-limited. No payment flow.
    if (image?.reference) return await editReference(image, task);
    const prompt = image?.changes ? `${task}\n${image.changes}` : task;
    const [width, height] = ratios[image?.ratio ?? '16:9'];
    const url = new URL(`https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}`);
    url.search = new URLSearchParams({ width: String(width), height: String(height), seed: String(randomInt(1, 1_000_000)), safe: 'true' }).toString();
    const deadline = Date.now() + 150000;
    const signal = AbortSignal.timeout(150000);
    const request = () => fetch(url, { redirect: 'error', signal });
    let response = await request();
    if (response.status === 503) {
      const delay = retrySeconds(response) * 1000;
      await response.body?.cancel();
      if (delay <= 45000 && Date.now() + delay + 10000 < deadline) {
        await wait(delay, undefined, { signal });
        response = await request();
      }
      if (response.status === 503) {
        throw Error(`Pollinations is temporarily unavailable (503). Retry in ${Math.max(1, retrySeconds(response))}s, or choose a local image under Upload thumbnail.`);
      }
    }
    if (response.status === 402 || response.status === 429) {
      const seconds = retrySeconds(response);
      throw Error(`Free image limit reached. Try again in ${seconds} seconds. No payment was made.`);
    }
    if (!response.ok || !response.headers.get('content-type')?.startsWith('image/jpeg')) {
      throw Error(`The free image service is unavailable (HTTP ${response.status}). Try again later.`);
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (!response.body) throw Error('The image service returned no image.');
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > 2_000_000) throw Error('The generated image is too large.');
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw Error('The image service returned an invalid image.');
    return {
      result: 'Thumbnail generated with Pollinations Classic. Review it below, then use Upload thumbnail. The free image may include a Pollinations logo.',
      fills: [],
      image: { mimeType: 'image/jpeg', fileName: 'hirepros-thumbnail.jpg', base64: bytes.toString('base64') }
    };
  } finally { generating = false; }
}
