const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const brief = el<HTMLTextAreaElement>('brief');
const apply = el<HTMLButtonElement>('apply');
let draft: { title: string; description: string } | undefined;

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
  const provider = (window as Window & { hirenym?: {request(task:string):Promise<string>} }).hirenym;
  const answer = el('answer');
  if (!provider) { answer.textContent = 'Enable this tab from the HireNym popup first.'; return; }
  answer.textContent = 'Waiting for your review in the console...';
  try { answer.textContent = await provider.request(brief.value); }
  catch (e) { answer.textContent = e instanceof Error ? e.message : 'Request failed.'; }
};
