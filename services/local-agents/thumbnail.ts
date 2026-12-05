import { randomInt } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import type { TaskResult } from '../../packages/contracts/tasks.js';

let generating = false;
function retrySeconds(response: Response): number {
  const hint = response.headers.get('retry-after')?.trim();
  if (hint && /^\d+$/.test(hint)) return Number(hint);
  const date = hint ? Date.parse(hint) : NaN;
  return Number.isFinite(date) ? Math.max(0, Math.ceil((date - Date.now()) / 1000)) : 45;
}

export async function generateThumbnail(task: string): Promise<TaskResult> {
  if (generating) throw Error('An image is already generating. Wait for it to finish.');
  if (task.length > 1500) throw Error('Keep thumbnail prompts under 1500 characters.');
  generating = true;
  try {
    // Classic is anonymous, public-cache, best-effort and rate-limited. No payment flow.
    const url = new URL(`https://image.pollinations.ai/prompt/${encodeURIComponent(task)}`);
    url.search = new URLSearchParams({ width: '768', height: '432', seed: String(randomInt(1, 1_000_000)), safe: 'true' }).toString();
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
