// Test helper: the parts of a browser Range the adapters use, for tests under linkedom (whose Range has
// no working boundary setters). Not imported by the extension.

import { selectedText } from './formulaSelection';

const indexIn = (node: Node) => Array.from(node.parentNode!.childNodes).indexOf(node as ChildNode);

export class TestRange {
  constructor(
    public startContainer: Node,
    public startOffset: number,
    public endContainer: Node,
    public endOffset: number,
  ) {}
  get collapsed(): boolean {
    return this.startContainer === this.endContainer && this.startOffset === this.endOffset;
  }
  get commonAncestorContainer(): Node {
    for (let n: Node | null = this.startContainer; n; n = n.parentNode) if (n.contains(this.endContainer)) return n;
    throw new Error('no common ancestor');
  }
  cloneRange(): TestRange {
    return new TestRange(this.startContainer, this.startOffset, this.endContainer, this.endOffset);
  }
  setStart(node: Node, offset: number): void {
    this.startContainer = node;
    this.startOffset = offset;
  }
  setEnd(node: Node, offset: number): void {
    this.endContainer = node;
    this.endOffset = offset;
  }
  setStartAfter(node: Node): void {
    this.setStart(node.parentNode!, indexIn(node) + 1);
  }
  setEndBefore(node: Node): void {
    this.setEnd(node.parentNode!, indexIn(node));
  }
  toString(): string {
    return selectedText(this as unknown as Range)
      .map((p) => p.text)
      .join('');
  }
}

export const testRange = (sc: Node, so: number, ec: Node, eo: number): Range => new TestRange(sc, so, ec, eo) as unknown as Range;

/** Every text node under `el` that holds more than whitespace, in order. */
export function textsUnder(el: Node): Text[] {
  const out: Text[] = [];
  const walk = (n: Node): void => {
    if (n.nodeType === 3) {
      if ((n as Text).data.trim()) out.push(n as Text);
    } else for (const c of Array.from(n.childNodes)) walk(c);
  };
  walk(el);
  return out;
}
