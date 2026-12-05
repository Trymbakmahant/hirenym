import type { FieldFill, PageContext, PageField } from '../../../../packages/contracts/page.js';

type Editor = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLElement;
export interface PageSnapshot {
  page: PageContext;
  targets: Map<string, { element: Editor; initial: string; signature: string }>;
  url: string;
}
const clean = (text: string | null | undefined, max: number) => (text || '').replace(/\s+/g, ' ').trim().slice(0, max);
const sensitive = /\b(password|passcode|secret|token|api.?key|credit.?card|card.?number|cvv|ssn|social.?security|otp)\b/i;
const prompt = /\b(brief|prompt|search|task|instruction)\b/i;

function referenced(el: HTMLElement, attribute: string) {
  const root = el.getRootNode() as Document | ShadowRoot;
  return (el.getAttribute(attribute) || '').split(/\s+/).filter(Boolean)
    .map(id => root.getElementById(id)?.textContent || '').join(' ');
}
function label(el: Editor) {
  const labels = 'labels' in el ? (el as HTMLInputElement).labels : null;
  return clean(el.getAttribute('aria-label') || referenced(el, 'aria-labelledby')
    || (labels ? [...labels].map(label => {
      const copy = label.cloneNode(true) as HTMLElement;
      copy.querySelectorAll('input, textarea, select, [contenteditable]').forEach(field => field.remove());
      return copy.textContent;
    }).join(' ') : '')
    || el.getAttribute('placeholder') || el.getAttribute('name') || el.id, 160);
}
function eligible(el: Editor): boolean {
  if (!el.isConnected || el.matches(':disabled') || el.closest('[inert], [aria-hidden="true"], [data-hirepros-ignore], [data-hirenym-ignore]')) return false;
  const box = el.getBoundingClientRect(), style = getComputedStyle(el);
  if (!box.width || !box.height || style.visibility !== 'visible' || style.display === 'none') return false;
  if (el.getAttribute('aria-readonly') === 'true' || el.getAttribute('aria-disabled') === 'true') return false;
  const hints = `${label(el)} ${el.id} ${el.getAttribute('name') || ''}`;
  if (sensitive.test(hints) || prompt.test(hints) || /^(cc-|one-time-code|current-password|new-password)/.test(el.getAttribute('autocomplete') || '')) return false;
  if (el instanceof HTMLInputElement) return el.type === 'text' && !el.disabled && !el.readOnly;
  if (el instanceof HTMLTextAreaElement) return !el.disabled && !el.readOnly;
  if (el instanceof HTMLSelectElement) return !el.disabled && !el.multiple && el.options.length <= 12;
  return el.isContentEditable;
}
function descriptor(el: Editor, id: string): PageField {
  const title = label(el) || 'Untitled field';
  const role: PageField['role'] = /\bsubject\b/i.test(title) ? 'subject'
    : /\b(title|headline)\b/i.test(title) ? 'title'
    : /\b(description|summary|caption|bio)\b/i.test(title) ? 'description'
    : /\b(body|message|content|notes)\b/i.test(title) ? 'body' : 'other';
  const field: PageField = {
    id, label: title, role,
    description: clean(referenced(el, 'aria-describedby') || el.getAttribute('placeholder') || el.getAttribute('title'), 240),
    kind: el instanceof HTMLSelectElement ? 'select' : el instanceof HTMLInputElement ? 'text'
      : el instanceof HTMLTextAreaElement ? 'textarea' : 'contenteditable',
    required: el.hasAttribute('required') || el.getAttribute('aria-required') === 'true'
  };
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) field.maxLength = el.maxLength < 0 ? 8000 : Math.min(el.maxLength, 8000);
  if (el instanceof HTMLSelectElement) {
    field.options = [...el.options].filter(option => !option.disabled && !(option.parentElement instanceof HTMLOptGroupElement && option.parentElement.disabled))
      .filter(option => option.value.length <= 80).map(option => ({ value: option.value, label: clean(option.label, 80) }));
  }
  return field;
}
function value(el: Editor) {
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement ? el.value : el.textContent || '';
}
export function capturePage(): PageSnapshot {
  const targets: PageSnapshot['targets'] = new Map();
  const fields: PageField[] = [];
  function scan(root: Document | ShadowRoot) {
    for (const el of root.querySelectorAll<HTMLElement>('*')) {
      if (fields.length >= 12) return;
      if (el.id === 'hirepros-host') continue;
      if (el.shadowRoot) scan(el.shadowRoot);
      if (!el.matches('input, textarea, select, [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]') || !eligible(el)) continue;
      if (el.parentElement?.isContentEditable) continue;
      const field = descriptor(el, `f_${crypto.randomUUID()}`);
      if (field.kind === 'select' && !field.options?.length) continue;
      fields.push(field);
      targets.set(field.id, { element: el, initial: value(el), signature: JSON.stringify(field) });
    }
  }
  scan(document);
  const snapshot: PageSnapshot = {
    url: location.href, targets,
    page: {
      version: 1, origin: location.origin, title: clean(document.title, 160),
      description: clean(document.querySelector<HTMLMetaElement>('meta[name="description"]')?.content, 240),
      headings: [...document.querySelectorAll<HTMLElement>('h1, h2')].filter(el => !el.isContentEditable && !el.closest('[contenteditable]'))
        .slice(0, 5).map(el => clean(el.textContent, 120)), fields
    }
  };
  return snapshot;
}

export function notesExcerpt(page: PageContext): string {
  function read(root: Element) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const parts: string[] = [];
    let length = 0;
    while (walker.nextNode() && length < 12000) {
      const parent = walker.currentNode.parentElement;
      if (!parent || parent.closest('script, style, nav, header, footer, aside, button, input, textarea, select, [contenteditable], [hidden], [aria-hidden="true"], #hirepros-host')) continue;
      if (!parent.getClientRects().length || getComputedStyle(parent).visibility !== 'visible') continue;
      const text = clean(walker.currentNode.textContent, 12000 - length);
      if (text) { parts.push(text); length += text.length + 1; }
    }
    return parts.join('\n').slice(0, 12000);
  }
  const preferred = document.querySelector('article, main, [role="main"]');
  let content = (preferred && read(preferred)) || read(document.body);
  while (content && JSON.stringify({ ...page, content }).length > 24000) content = content.slice(0, Math.floor(content.length * 0.9));
  return content;
}
function unchanged(snapshot: PageSnapshot, fill: FieldFill): boolean {
  const target = snapshot.targets.get(fill.fieldId);
  return !!target && snapshot.url === location.href && eligible(target.element)
    && value(target.element) === target.initial
    && JSON.stringify(descriptor(target.element, fill.fieldId)) === target.signature;
}
export function applyFills(snapshot: PageSnapshot, fills: FieldFill[]): string[] {
  // Preflight every target before changing anything. Never redirect a stale ID to a new element.
  if (fills.some(fill => !unchanged(snapshot, fill))) throw Error('The page or a field changed. Scan the page and generate a fresh result.');
  const applied: string[] = [];
  for (const fill of fills) {
    if (!unchanged(snapshot, fill)) throw Error('The page updated during Apply. Scan again before filling the remaining fields.');
    const el = snapshot.targets.get(fill.fieldId)!.element;
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
      const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype : el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype : HTMLSelectElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, fill.value);
    } else el.textContent = fill.value;
    el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
    applied.push(snapshot.page.fields.find(field => field.id === fill.fieldId)!.label);
  }
  return applied;
}
