import { describe, expect, it } from 'vitest';
import { isChatSwitch } from './chatSwitch';

describe('isChatSwitch', () => {
  it('a different id is a switch', () => {
    expect(isChatSwitch('chat-1', 'chat-2')).toBe(true);
  });

  it('null in between is not (the Gemini app has no chat for a moment mid-switch)', () => {
    expect(isChatSwitch('chat-1', null)).toBe(false);
  });

  it('the same id is not, including the same id after a null', () => {
    expect(isChatSwitch('chat-1', 'chat-1')).toBe(false);
    expect(isChatSwitch('chat-1', null)).toBe(false);
    expect(isChatSwitch('chat-1', 'chat-1')).toBe(false);
  });

  it('a local- id that stays is not', () => {
    expect(isChatSwitch('local-abc~load1', 'local-abc~load1')).toBe(false);
  });

  it('a click that had no chat id is never a switch (ruling)', () => {
    expect(isChatSwitch(null, 'chat-2')).toBe(false);
    expect(isChatSwitch(null, null)).toBe(false);
  });
});
