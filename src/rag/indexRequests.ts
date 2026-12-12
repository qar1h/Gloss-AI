// Lets code outside the indexer ask for an index pass without importing it (the Explain path, when it
// finds messages on the page that are not indexed: live check B8). The indexer registers itself.

let listener: (() => void) | null = null;

export function onIndexPassRequested(callback: () => void): void {
  listener = callback;
}

/** Start an index pass now (queued behind one in flight). A no-op until the indexer has started. */
export function requestIndexPass(): void {
  listener?.();
}
