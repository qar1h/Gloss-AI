// Elements whose content is never readable text, on any site: style sheets, scripts, inert templates
// and script-off fallbacks. Their textContent is CSS, code or markup, never what the chat says.
// Seen live 2026-12-08 (v11): a <style> inside ChatGPT's interactive graph widget put about 900
// characters of CSS into a prompt. A general HTML rule, so it lives here and every site's reader
// uses it; site-specific exclusions stay in each adapter.
//
// The fixtures can never show these: the capture helper strips <script> and <style> when it saves.
// So the tests use small hand-built DOMs.

export const NON_TEXT_SELECTOR = 'style, script, noscript, template';

/** True for an element whose content is never readable text. */
export function isNonText(el: Element): boolean {
  return el.matches(NON_TEXT_SELECTOR);
}

/** `node.textContent`, minus anything inside a non-text element. */
export function readableText(node: Node): string {
  if (node.nodeType === 3) return node.textContent ?? '';
  if (node.nodeType !== 1) return '';
  const el = node as Element;
  if (isNonText(el)) return '';
  if (!el.querySelector(NON_TEXT_SELECTOR)) return el.textContent ?? '';
  let out = '';
  for (const child of Array.from(el.childNodes)) out += readableText(child);
  return out;
}

/** Removes every non-text element from `clone` (for readers that edit a copy before reading it). */
export function stripNonText(clone: Element): void {
  clone.querySelectorAll(NON_TEXT_SELECTOR).forEach((n) => n.remove());
}
