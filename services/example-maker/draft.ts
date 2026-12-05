const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const brief = el<HTMLTextAreaElement>('brief');
const apply = el<HTMLButtonElement>('apply');
let draft: { title: string; description: string } | undefined;
let thumbnailUrl: string | undefined;
el<HTMLInputElement>('thumbnail').onchange = () => {
  if (thumbnailUrl) URL.revokeObjectURL(thumbnailUrl);
  thumbnailUrl = undefined;
  const file = el<HTMLInputElement>('thumbnail').files?.[0];
  const image = el<HTMLImageElement>('thumbnail-preview');
  image.hidden = true; image.removeAttribute('src');
  if (!file) { el('thumbnail-status').textContent = 'No thumbnail selected.'; return; }
  thumbnailUrl = URL.createObjectURL(file);
  image.src = thumbnailUrl; image.hidden = false;
  el('thumbnail-status').textContent = `${file.name} selected. Local preview only.`;
};

el('generate').onsubmit = event => {
  event.preventDefault();
  const text = brief.value.trim();
  if (!text) return;
  draft = { title: text.split(/\s+/).slice(0, 9).join(' '), description: `In this video: ${text}` };
  el('preview').textContent = `${draft.title}\n${draft.description}`;
  apply.disabled = false;
};
brief.oninput = () => { draft = undefined; apply.disabled = true; el('preview').textContent = ''; };
apply.onclick = () => {
  if (!draft) return;
  el<HTMLInputElement>('title').value = draft.title;
  el<HTMLTextAreaElement>('description').value = draft.description;
};

el('ask').onclick = async () => {
  const provider = (window as Window & { hirepros?: { request(task:string):Promise<{result:string;fields?:Record<string,string>;agent?:string}> } }).hirepros;
  const answer = el('answer');
  if (!provider) { answer.textContent = 'Open the HirePros panel with ⌘⇧Y, or click the extension icon → Open agent panel.'; return; }
  answer.textContent = 'Review and run the task in the HirePros panel, then choose Apply to page.';
  try {
    const payload = await provider.request(brief.value);
    answer.textContent = `${payload.agent ? `Agent: ${payload.agent}\n` : ''}${payload.result}`;
  } catch (e) { answer.textContent = e instanceof Error ? e.message : 'Request failed.'; }
};
