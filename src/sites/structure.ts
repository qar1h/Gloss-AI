// Debug descriptions of page structure, for the console only. Never text, never attribute values:
// chat content (and ids or tokens in attributes) must not reach a log the user might paste.

/** An element's first class, or ''. From the attribute: `classList[0]` is not supported everywhere (linkedom). */
export function firstClass(el: Element): string {
  return (el.getAttribute('class') ?? '').trim().split(/\s+/)[0] ?? '';
}

/** An element as `tag[attribute names]`, the names sorted. E.g. `div[class data-index id]`. */
export function elementShape(el: Element): string {
  const tag = el.tagName.toLowerCase();
  const names = Array.from(el.attributes, (a) => a.name).sort();
  return names.length > 0 ? `${tag}[${names.join(' ')}]` : tag;
}

/**
 * The indexer's debug line for rows or parts an adapter could not fully read, one per line, so it
 * is readable as printed (Chrome folds an array argument to "Array(1)").
 */
export function unreadRowsLog(rows: string[]): string {
  return ['[highlight-explainer] rows or parts not fully read (structure only, never text):', ...rows].join('\n  ');
}
