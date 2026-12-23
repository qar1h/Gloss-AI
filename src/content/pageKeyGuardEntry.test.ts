// Task 16b: the page-world guard's entrypoint and what its bundle may contain. The page can see and
// tamper with page-world code, so the guard module imports nothing (no chrome.*, no settings, no logger
// reach it through an import) and logs nothing. The built manifest is checked by hand in the task report.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

const source = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

describe('the ChatGPT page-world key guard entrypoint', () => {
  it('is a MAIN world, document_start content script for chatgpt.com only, and installs the guard on window', async () => {
    const defined: Record<string, unknown>[] = [];
    vi.stubGlobal('defineContentScript', (definition: Record<string, unknown>) => {
      defined.push(definition);
      return definition;
    });
    const install = vi.fn();
    vi.doMock('@/content/pageKeyGuard', () => ({ installPageKeyGuard: install }));
    const { default: definition } = (await import('@/entrypoints/chatgpt-key-guard.content')) as unknown as {
      default: { matches: string[]; world: string; runAt: string; main: () => void };
    };
    expect(definition.matches).toEqual(['https://chatgpt.com/*']);
    expect(definition.world).toBe('MAIN');
    expect(definition.runAt).toBe('document_start');
    const fakeWindow = {};
    vi.stubGlobal('window', fakeWindow);
    definition.main();
    expect(install).toHaveBeenCalledTimes(1);
    expect(install).toHaveBeenCalledWith(fakeWindow);
    vi.unstubAllGlobals();
    vi.doUnmock('@/content/pageKeyGuard');
  });

  it('the entrypoint imports only the guard module', () => {
    const imports = source('../entrypoints/chatgpt-key-guard.content.ts').match(/^import .*$/gm) ?? [];
    expect(imports).toEqual(["import { installPageKeyGuard } from '@/content/pageKeyGuard';"]);
  });

  it('the guard module imports nothing, calls no chrome.* or browser.* API, logs nothing and writes no HTML', () => {
    const code = source('./pageKeyGuard.ts')
      .replace(/\/\*[\s\S]*?\*\//g, '') // comments may name what the code must not do
      .replace(/\/\/.*$/gm, '');
    expect(code).not.toMatch(/^\s*import\b/m);
    expect(code).not.toMatch(/\bimport\(/);
    expect(code).not.toMatch(/\bchrome\./);
    expect(code).not.toMatch(/\bbrowser\./);
    expect(code).not.toMatch(/\bconsole\./);
    expect(code).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|createElement\(\s*['"]script/);
  });
});
