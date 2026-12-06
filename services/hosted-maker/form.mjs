const normalize = value => value.replace(/[*_]/g, '').trim().replace(/\s+/g, ' ').toLowerCase();

function factsFrom(text) {
  const facts = new Map();
  for (const line of text.split(/\r?\n|;\s*/)) {
    const match = line.match(/^\s*(?:[-*]\s+)?([^:]{1,160}):\s*(.+)$/);
    if (!match) continue;
    const key = normalize(match[1]), value = match[2].replace(/^\*\*\s*/, '').trim();
    const values = facts.get(key) ?? new Set();
    values.add(value);
    facts.set(key, values);
  }
  return facts;
}

// These hosted makers draft template copy and copy supplied facts; they do not
// infer personal information. Only the extension can apply the returned values.
export function formResult(task, page, sourceText, beta = false) {
  if (!page || !Array.isArray(page.fields) || !page.fields.length || page.fields.length > 12) {
    throw Error('Open a page with editable fields before running form filling.');
  }
  if (sourceText !== undefined && (typeof sourceText !== 'string' || !sourceText.trim() || sourceText.length > 12000)) {
    throw Error('Invalid source document text.');
  }
  const supplied = factsFrom(task), documentFacts = factsFrom(sourceText ?? '');
  const topicMatch = task.match(/\b(?:about|explaining|introducing)\s+(.+)/i);
  const topic = (topicMatch?.[1] ?? task)
    .replace(/^(?:please\s+)?(?:write|draft|create|generate)\s+/i, '')
    .replace(/[.!?]+$/, '').trim().slice(0, 160);
  const title = topic ? topic[0].toUpperCase() + topic.slice(1) : '';
  const description = beta
    ? `An introduction to ${topic}.\n\nExplore the main ideas and what to consider next.`
    : `Explore ${topic} in this overview of the topic and its key ideas.`;
  const seen = new Set(), fills = [];
  let remaining = 12000;
  for (const field of page.fields) {
    if (!field || typeof field.id !== 'string' || !/^f_[a-zA-Z0-9_-]{1,48}$/.test(field.id)
      || seen.has(field.id) || typeof field.label !== 'string' || field.label.length > 160
      || !['text','textarea','contenteditable','select'].includes(field.kind)
      || !['title','subject','description','body','other'].includes(field.role)) {
      throw Error('Invalid form field metadata.');
    }
    seen.add(field.id);
    const limit = field.maxLength ?? 8000;
    if (!Number.isInteger(limit) || limit < 0 || limit > 8000) throw Error('Invalid field character limit.');
    if (field.kind === 'select' && (!Array.isArray(field.options) || !field.options.length || field.options.length > 12
      || field.options.some(option => !option || typeof option.label !== 'string' || option.label.length > 80
        || typeof option.value !== 'string' || option.value.length > 80))) throw Error('Invalid dropdown options.');

    const key = normalize(field.label);
    const values = supplied.get(key) ?? documentFacts.get(key);
    // Ambiguous values must be reviewed by the user instead of guessed.
    if (values && values.size !== 1) continue;
    let value = values ? [...values][0] : undefined;
    const factual = value !== undefined;
    if (!factual) {
      // With an attached document or labelled facts, copy only matching facts.
      if (sourceText || supplied.size || field.kind === 'select'
        || /\b(name|email|phone|address|date|birth|age|salary|price|budget|company|employer|job|account|password)\b/i.test(field.label)) continue;
      if (field.role === 'title' || field.role === 'subject') value = title;
      else if (field.role === 'description' || field.role === 'body') value = description;
      else continue;
    }
    if (field.kind === 'select') {
      const exact = field.options.find(option => option.value === value);
      const labelled = field.options.filter(option => normalize(option.label) === normalize(value));
      const option = exact ?? (labelled.length === 1 ? labelled[0] : undefined);
      if (!option?.value) continue;
      value = option.value;
    }
    // Never silently truncate a fact, email address or dropdown value.
    if (factual && value.length > limit) continue;
    value = value.slice(0, limit);
    if (!value || value.length > remaining) continue;
    remaining -= value.length;
    fills.push({ fieldId: field.id, value });
  }
  if (!fills.length) throw Error('No matching values to fill. Supply labelled facts such as Name: Ada, or request a title and description.');
  return {
    result: `Prepared ${fills.length} field${fills.length === 1 ? '' : 's'} for review. ${page.fields.length - fills.length} left unchanged. ${
      sourceText || supplied.size ? 'Copied matching supplied values.' : 'Generated template copy.'} Review the values before applying them.`,
    fills
  };
}
