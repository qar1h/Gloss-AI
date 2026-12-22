// The shared part of the adapters' selection-chip readers (v12 Task 12): the rects of the elements a
// site's chip selector matches, without the ones that have no size (a chip that is hidden, or not
// laid out yet). The selectors themselves live in each site's adapter. Only ever moves our button.

export function chipRects(selector: string, root: ParentNode = document): DOMRect[] {
  const rects: DOMRect[] = [];
  for (const el of Array.from(root.querySelectorAll(selector))) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) rects.push(r);
  }
  return rects;
}
