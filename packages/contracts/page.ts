// Versioned, bounded metadata shared with makers. No DOM selectors or field values.
export interface PageField {
  id: string;
  label: string;
  description: string;
  kind: 'text' | 'textarea' | 'contenteditable' | 'select';
  role: 'title' | 'description' | 'subject' | 'body' | 'other';
  required: boolean;
  maxLength?: number;
  options?: { value: string; label: string }[];
}
export interface PageContext {
  version: 1;
  origin: string;
  title: string;
  description: string;
  headings: string[];
  fields: PageField[];
  content?: string;
}
export interface FieldFill { fieldId: string; value: string }

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid page metadata.');
  return value as Record<string, unknown>;
}
function text(value: unknown, max: number): string {
  if (typeof value !== 'string' || value.length > max) throw Error('Invalid page metadata.');
  return value;
}
export function parsePageContext(value: unknown): PageContext | undefined {
  if (value === undefined) return undefined;
  if (JSON.stringify(value).length > 24000) throw Error('Page metadata is too large.');
  const page = record(value);
  const origin = new URL(text(page.origin, 300));
  if (!['http:', 'https:'].includes(origin.protocol) || origin.origin !== page.origin || page.version !== 1) {
    throw Error('Invalid page origin or version.');
  }
  if (!Array.isArray(page.fields) || page.fields.length > 12 || !Array.isArray(page.headings) || page.headings.length > 5) {
    throw Error('Too many page fields or headings.');
  }
  const ids = new Set<string>();
  const fields = page.fields.map(value => {
    const field = record(value);
    const id = text(field.id, 50);
    if (!/^f_[a-zA-Z0-9_-]+$/.test(id) || ids.has(id)) throw Error('Invalid or repeated page field ID.');
    ids.add(id);
    if (!['text', 'textarea', 'contenteditable', 'select'].includes(String(field.kind))
      || !['title', 'description', 'subject', 'body', 'other'].includes(String(field.role))
      || typeof field.required !== 'boolean') throw Error('Invalid page field type.');
    const result: PageField = {
      id, label: text(field.label, 160), description: text(field.description, 240),
      kind: field.kind as PageField['kind'], role: field.role as PageField['role'], required: field.required
    };
    if (field.maxLength !== undefined) {
      if (!Number.isInteger(field.maxLength) || Number(field.maxLength) < 0 || Number(field.maxLength) > 8000) throw Error('Invalid field length.');
      result.maxLength = Number(field.maxLength);
    }
    if (result.kind === 'select') {
      if (!Array.isArray(field.options) || !field.options.length || field.options.length > 12) throw Error('Invalid field options.');
      result.options = field.options.map(value => {
        const option = record(value);
        return { value: text(option.value, 80), label: text(option.label, 80) };
      });
    }
    return result;
  });
  return {
    version: 1, origin: origin.origin, title: text(page.title, 160),
    description: text(page.description, 240), headings: page.headings.map(value => text(value, 120)), fields,
    ...(page.content === undefined ? {} : { content: text(page.content, 12000) })
  };
}
export function validateFills(value: unknown, page: PageContext): FieldFill[] {
  if (!Array.isArray(value) || value.length > page.fields.length) throw Error('Invalid agent field changes.');
  const seen = new Set<string>();
  return value.map(value => {
    const fill = record(value);
    const field = page.fields.find(field => field.id === fill.fieldId);
    if (!field || seen.has(field.id)) throw Error('Agent returned an unknown or repeated field.');
    seen.add(field.id);
    if (typeof fill.value !== 'string' || fill.value.length > (field.maxLength ?? 8000)) throw Error('Agent exceeded a field length limit.');
    if (field.kind === 'select' && !field.options?.some(option => option.value === fill.value)) throw Error('Agent returned an invalid selection.');
    return { fieldId: field.id, value: fill.value };
  });
}

// Old makers remain usable when their result has an unambiguous destination.
export function legacyFills(result: string, fields: Record<string, string> | undefined, page: PageContext): FieldFill[] {
  const fills: FieldFill[] = [];
  for (const field of page.fields) {
    const aliases = { title: 'subject', subject: 'title', body: 'description', description: 'body', other: '' };
    const value = fields?.[field.role] ?? fields?.[aliases[field.role]];
    if (value && field.kind !== 'select' && page.fields.filter(other => other.role === field.role).length === 1) {
      fills.push({ fieldId: field.id, value: value.slice(0, field.maxLength ?? 8000) });
    }
  }
  if (!fills.length) {
    const targets = page.fields.filter(field => field.kind === 'textarea' || field.kind === 'contenteditable');
    if (targets.length === 1) fills.push({ fieldId: targets[0].id, value: result.slice(0, targets[0].maxLength ?? 8000) });
  }
  return validateFills(fills, page);
}
