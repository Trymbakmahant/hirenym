const base = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
export const model = process.env.OLLAMA_MODEL || 'qwen2.5:1.5b';

export async function modelStatus() {
  try {
    const response = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(3000) });
    const data = await response.json() as { models?: { name: string }[] };
    return { reachable: response.ok, model, ready: !!data.models?.some(item => item.name === model) };
  } catch { return { reachable: false, model, ready: false }; }
}
let generating = false;
export async function generateJson(system: string, input: unknown, schema: object): Promise<unknown> {
  if (generating) throw Error('The local text model is busy. Wait for the current task to finish.');
  generating = true;
  try {
    const response = await fetch(`${base}/api/chat`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(150000),
      body: JSON.stringify({
        model, stream: false, format: schema, keep_alive: '5m',
        options: { temperature: 0.2, num_ctx: 8192, num_predict: 1800 },
        messages: [
          { role: 'system', content: `${system}\nReturn JSON matching this schema: ${JSON.stringify(schema)}` },
          { role: 'user', content: JSON.stringify(input) }
        ]
      })
    });
    if (response.status === 404) throw Error(`Download the text model first: ollama pull ${model}`);
    if (!response.ok) throw Error(`Ollama rejected this request (HTTP ${response.status}). Check model and structured-output compatibility.`);
    const data = await response.json() as { message?: { content?: string } };
    if (!data.message?.content) throw Error('The local model returned an empty result.');
    try { return JSON.parse(data.message.content); }
    catch { throw Error('The local model returned invalid JSON. Try a shorter task.'); }
  } catch (error) {
    if (error instanceof TypeError) throw Error('Ollama is not reachable. Start it with ollama serve.');
    if (error instanceof Error && error.name === 'TimeoutError') throw Error('The local model timed out. Try a shorter page or task.');
    throw error;
  } finally { generating = false; }
}
