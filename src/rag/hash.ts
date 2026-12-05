// sha256 hex digest, truncated to 16 hex chars (64 bits) — enough to detect content
// changes for incremental indexing. Not used for anything security-sensitive.

export async function hashText(text: string): Promise<string> {
  return (await sha256Hex(text)).slice(0, 16);
}

/**
 * The full sha256 hex digest. Used where a collision would silently hand one text another text's
 * data (the shared vector cache, keyed by the text sent to the model), so nothing is truncated.
 */
export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
