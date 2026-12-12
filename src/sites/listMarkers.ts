// List item markers, the same on every site. A browser draws list numbers with CSS (::marker), so
// they are not in the DOM text the readers read: an <ol> "1. Saturn 2. Jupiter" was read as
// "Saturn", "Jupiter" (seen live on ChatGPT, 2026-12-12), and the prompt lost the order the answer
// gave. Every reader (claude.ts, chatgptBlocks.ts, geminiAppBlocks.ts) puts the marker back with
// these functions, numbering as the browser does. Table rows, which the readers also emit as
// list-item blocks, never come through here.

/** The marker an <li> is shown with: "1." … in an <ol> (start, value and reversed respected), "-" in a <ul>, else null. */
export function listMarker(li: Element): string | null {
  const list = li.parentElement;
  const tag = list?.tagName.toLowerCase();
  if (tag === 'ul') return '-';
  if (!list || tag !== 'ol') return null;
  const items = Array.from(list.children).filter((c) => c.tagName.toLowerCase() === 'li');
  const reversed = list.hasAttribute('reversed');
  const start = parseInt(list.getAttribute('start') ?? '', 10);
  let n = Number.isFinite(start) ? start : reversed ? items.length : 1;
  for (const item of items) {
    const value = parseInt(item.getAttribute('value') ?? '', 10);
    if (Number.isFinite(value)) n = value;
    if (item === li) return `${n}.`;
    n += reversed ? -1 : 1;
  }
  return null;
}

/** How many list items enclose this one (0 for a top-level item). */
function nesting(li: Element): number {
  let depth = 0;
  for (let el = li.parentElement; el; el = el.parentElement) if (el.tagName.toLowerCase() === 'li') depth++;
  return depth;
}

/** A list item's text with its marker, indented two spaces per enclosing item. Empty text stays empty. */
export function withListMarker(li: Element, text: string): string {
  const marker = listMarker(li);
  if (!text || !marker) return text;
  return `${'  '.repeat(nesting(li))}${marker} ${text}`;
}
