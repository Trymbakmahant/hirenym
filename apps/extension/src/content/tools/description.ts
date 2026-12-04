import type { TaskResult } from '../../../../../packages/contracts/tasks.js';
import type { PageContext } from '../../../../../packages/contracts/page.js';

export interface DescriptionPreview { label: string; text: string }
export function previewDescriptions(result: TaskResult, page: PageContext): DescriptionPreview[] {
  const descriptions = (result.fills ?? []).flatMap(fill => {
    const field = page.fields.find(field => field.id === fill.fieldId);
    if (!field || !(['description', 'body'].includes(field.role)
      || field.kind === 'textarea' || field.kind === 'contenteditable')) return [];
    return [{ label: field.label, text: fill.value }];
  });
  if (descriptions.length) return descriptions;
  const text = result.fields?.description ?? result.fields?.body ?? result.result;
  return [{ label: 'Agent text', text }];
}
