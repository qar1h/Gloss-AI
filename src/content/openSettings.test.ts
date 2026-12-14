// Open settings from the tab (v12 Task 7 fix 1): the background acknowledges the request, so a
// successful open resolves quietly; a refused one rejects with the background's message.

import { describe, expect, it, vi } from 'vitest';
import { openSettingsPage } from './openSettings';

describe('openSettingsPage', () => {
  it('sends gloss-open-options and resolves on the acknowledgement, logging nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const send = vi.fn(async () => ({ ok: true }));
    await expect(openSettingsPage(send)).resolves.toBeUndefined();
    expect(send).toHaveBeenCalledWith({ type: 'gloss-open-options' });
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('rejects with the background\'s message when it could not open the page', async () => {
    await expect(openSettingsPage(async () => ({ ok: false, error: 'no options page' }))).rejects.toThrow('no options page');
  });

  it('rejects when sending fails (the extension context is gone)', async () => {
    const send = async () => {
      throw new Error('Extension context invalidated.');
    };
    await expect(openSettingsPage(send)).rejects.toThrow('Extension context invalidated.');
  });
});
