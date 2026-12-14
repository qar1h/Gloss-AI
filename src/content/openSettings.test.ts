// Open settings from the tab (v12 Task 7 fix 1): the background acknowledges the request, so a
// successful open resolves; a refused one rejects with the background's message. Batch A fix, item 3:
// the press and its result are logged in the tab console, and an answer that is not the background's
// is a failure, never a silent success.

import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { openSettingsPage } from './openSettings';

let info: MockInstance;
let warn: MockInstance;

beforeEach(() => {
  info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  info.mockRestore();
  warn.mockRestore();
});

describe('openSettingsPage', () => {
  it('logs the press, sends gloss-open-options, and logs how it was opened', async () => {
    const send = vi.fn(async () => ({ ok: true, via: 'openOptionsPage' }));
    await expect(openSettingsPage(send)).resolves.toBeUndefined();
    expect(send).toHaveBeenCalledWith({ type: 'gloss-open-options' });
    expect(info.mock.calls.map((call) => call[0])).toEqual([
      '[gloss-ai] Open settings pressed.',
      '[gloss-ai] the settings page was opened (via openOptionsPage).',
    ]);
    expect(warn).not.toHaveBeenCalled();
  });

  it("rejects with the background's message when it could not open the page", async () => {
    await expect(openSettingsPage(async () => ({ ok: false, error: 'no options page' }))).rejects.toThrow('no options page');
    expect(info.mock.calls[0]![0]).toBe('[gloss-ai] Open settings pressed.');
  });

  it('rejects when nothing (or something else) answered: never a silent success', async () => {
    await expect(openSettingsPage(async () => undefined)).rejects.toThrow('did not answer');
    await expect(openSettingsPage(async () => 'yes')).rejects.toThrow('did not answer');
  });

  it('rejects when sending fails (the extension context is gone)', async () => {
    const send = async () => {
      throw new Error('Extension context invalidated.');
    };
    await expect(openSettingsPage(send)).rejects.toThrow('Extension context invalidated.');
  });
});
