import { randomInt } from 'node:crypto';
import type { TaskResult } from '../../packages/contracts/tasks.js';

let generating = false;
export async function generateThumbnail(task: string): Promise<TaskResult> {
  if (generating) throw Error('An image is already generating. Wait for it to finish.');
  if (task.length > 1500) throw Error('Keep thumbnail prompts under 1500 characters.');
  generating = true;
  try {
    // Classic is anonymous, public-cache, best-effort and rate-limited. No payment flow.
    const url = new URL(`https://image.pollinations.ai/prompt/${encodeURIComponent(task)}`);
    url.search = new URLSearchParams({ width: '768', height: '432', seed: String(randomInt(1, 1_000_000)), safe: 'true' }).toString();
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(150000) });
    if (response.status === 402 || response.status === 429) {
      const retry = Number(response.headers.get('retry-after'));
      const seconds = Number.isFinite(retry) && retry > 0 ? Math.ceil(retry) : 45;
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
      image: { mimeType: 'image/jpeg', fileName: 'hirenym-thumbnail.jpg', base64: bytes.toString('base64') }
    };
  } finally { generating = false; }
}
