import type { Snapshot, Route, TaskResult } from '../../packages/contracts/tasks.js';
import '@ui-sdk/web/toggle';
import { activity } from './activity.js';

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const task = el<HTMLTextAreaElement>('task'), skill = el<HTMLSelectElement>('skill');
let snapshot: Snapshot, selected: Route | undefined, job = '', busy = false, onlyMine = false;
const requestId = new URLSearchParams(location.hash.slice(1)).get('request');
let requester = '';
async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/${path}`, body === undefined ? {} : { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json(); if (!res.ok) throw Error(data.error || 'Request failed.');
  return data;
}
async function action(fn: () => Promise<void>) {
  if (busy) return;
  busy = true; el('status').textContent = 'Working…'; activity(el('status'));
  try { await fn(); el('status').textContent = ''; }
  catch (e) { el('status').textContent = e instanceof Error ? e.message : 'Request failed.'; }
  finally { busy = false; }
}
function reset() {
  selected = undefined; job = ''; el('choice').hidden = true; el('output').hidden = true;
}
function render() {
  const { agents, demo } = snapshot;
  el('mode').textContent = snapshot.localAgents ? 'LOCAL AI AGENTS' : demo ? 'LOCAL SANDBOX' : 'ENS / SEPOLIA';
  el('hint').textContent = snapshot.localAgents ? 'Local testing: form and notes use Ollama; thumbnails use Pollinations. These .demo names are not ENS registrations.'
    : demo ? 'Sandbox uses local template agents, not ENS records. Start live mode to register a name.' : 'Reads the skill and task destination from the maker’s ENS records.';
  el('register').querySelector('button')!.disabled = demo;
  el('agents').textContent = String(agents.filter(a => a.enabled).length);
  el('runs').textContent = String(agents.reduce((n,a) => n+a.completed,0));
  const accepted = agents.reduce((n,a) => n+a.accepted,0), rejected = agents.reduce((n,a) => n+a.rejected,0);
  el('votes').textContent = `${accepted} / ${accepted+rejected}`;
  const list = el('list'); list.replaceChildren();
  for (const a of agents.filter(a => !onlyMine || a.managed)) {
    const row = document.createElement('div'); row.className = 'row';
    const name = document.createElement('b'); name.textContent = a.name;
    const stats = document.createElement('p'); stats.textContent = `${a.skill} · ${a.completed} jobs · ${a.accepted}/${a.accepted+a.rejected} accepted`;
    const button = document.createElement('button'); button.className = 'alt';
    button.textContent = !a.managed ? 'Add to my listings' : a.enabled ? 'Pause for me' : 'Enable for me';
    button.onclick = () => action(async () => { await api('manage', { name:a.name, enabled:!a.managed || !a.enabled }); reset(); await refresh(); });
    row.append(name, stats, button); list.append(row);
  }
  if (!list.children.length) list.textContent = 'No matching listings yet.';
}
async function refresh() { snapshot = await api<Snapshot>('dashboard'); render(); }
task.oninput = reset; skill.onchange = reset;
el('mine').addEventListener('pressedchange', event => {
  onlyMine = (event as CustomEvent<{value:boolean}>).detail.value;
  if (snapshot) render();
});
el('register').onsubmit = e => { e.preventDefault(); void action(async () => {
  await api('register', { name:el<HTMLInputElement>('name').value }); reset(); await refresh();
}); };
el('route').onsubmit = e => { e.preventDefault(); void action(async () => {
  reset(); const brief = task.value, kind = skill.value;
  const route = await api<Route>('route', { task:brief, skill:kind });
  if (brief !== task.value || kind !== skill.value) return;
  selected = route;
  const total = route.accepted + route.rejected;
  el('why').textContent = `${route.name}\n${route.skill} · ${total ? `${route.accepted} of ${total} rated jobs accepted` : 'No ratings yet'}\nDestination: ${route.endpoint}`;
  el<HTMLMeterElement>('signal').value = (route.accepted + 1) / (total + 2);
  el('choice').hidden = false;
}); };
el('send').onclick = () => action(async () => {
  if (!selected) return;
  const route = selected;
  reset(); task.disabled = true; skill.disabled = true;
  try {
    const output = await api<TaskResult & {id:string}>('run', {task:task.value,skill:skill.value,name:route.name,endpoint:route.endpoint});
    job = output.id; el('result').textContent = output.result; el('output').hidden = false; el('feedback').hidden = false;
    const image = el<HTMLImageElement>('image-result');
    image.hidden = !output.image;
    if (output.image) image.src = `data:${output.image.mimeType};base64,${output.image.base64}`;
    else image.removeAttribute('src');
    el('share').hidden = !requester;
    await refresh();
  } finally { task.disabled = false; skill.disabled = false; }
});
for (const verdict of ['accept','reject']) el(verdict).onclick = () => action(async () => {
  await api('rate', { id:job, verdict }); el('feedback').hidden = true; await refresh();
});
if (requestId) {
  window.addEventListener('message', e => {
    if (e.source !== window || e.origin !== location.origin || e.data?.id !== requestId) return;
    if (e.data.type === 'hn:brief' && typeof e.data.task === 'string') {
      task.value = e.data.task; requester = e.data.origin;
      el('source').textContent = `Request from ${requester}. Review before sending.`;
      el('share').textContent = `Share result with ${requester}`;
    }
    if (e.data.type === 'hn:shared') {
      el('source').textContent = e.data.ok ? 'Result returned to requesting page.' : 'Request expired or source page closed.';
      el('share').hidden = true;
    }
  });
  window.postMessage({ type:'hn:load', id:requestId }, location.origin);
}
el('share').onclick = () => {
  if (job && requester) window.postMessage({ type:'hn:share', id:requestId, result:el('result').textContent }, location.origin);
};
void action(refresh);
