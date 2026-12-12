// claude.ai list items keep their markers (src/sites/listMarkers.ts): a browser draws list numbers
// with CSS, so they are not in the DOM text the reader reads.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseHTML } from 'linkedom';
import { beforeAll, describe, expect, it } from 'vitest';
import type { SiteAdapter } from './types';

let adapter: SiteAdapter;

function loadDom(bodyHtml: string): Document {
  const { document, window } = parseHTML(`<!doctype html><html><body>${bodyHtml}</body></html>`);
  const g = globalThis as unknown as Record<string, unknown>;
  g.document = document;
  g.Node = (window as unknown as { Node: unknown }).Node;
  g.location = { pathname: '/chat/test-conversation' };
  return document as unknown as Document;
}
const asRow = (index: number, role: 'human' | 'assistant', inner: string) =>
  `<div data-testid="transcript-row" data-index="${index}" data-perf-row="${role}" data-perf-row-streaming="false">${inner}</div>`;

beforeAll(async () => {
  loadDom('<div></div>');
  adapter = (await import('./claude')).claudeAdapter;
});

describe('claude.ai list items keep their markers', () => {
  it('numbers claude-message.html\'s <ol>, 1 to 17, in the blocks and in the message text sent', () => {
    const fixture = readFileSync(resolve(__dirname, '../../fixtures/claude-message.html'), 'utf8');
    loadDom(asRow(1, 'assistant', `<div data-cds="Prose">${fixture}</div>`));
    const [message] = adapter.getAllMessages();
    const items = adapter.getMessageBlocks(message!.element).filter((b) => b.type === 'list-item');
    expect(items.map((b) => b.text.split(' ')[0])).toEqual(Array.from({ length: 17 }, (_, i) => `${i + 1}.`));
    expect(items[0]!.text.startsWith('1. No Poverty')).toBe(true);
    expect(adapter.getMessageContent(message!.element)).toContain('\n\n2. ');
  });

  it('marks a <ul> item with "-" and respects <ol start>', () => {
    loadDom(asRow(1, 'assistant', '<div data-cds="Prose"><div data-perf-reply-text=""><ol start="3"><li>Saturn</li><li>Jupiter</li></ol><ul><li>Moon</li></ul></div></div>'));
    const [message] = adapter.getAllMessages();
    expect(adapter.getMessageBlocks(message!.element).map((b) => b.text)).toEqual(['3. Saturn', '4. Jupiter', '- Moon']);
  });
});
