// Shows/hides/positions the small floating "Explain" button near a selection.
// Lives in a Shadow DOM (via WXT's createShadowRootUi) so the host page's CSS can't
// distort it and it can never leak styles onto the host page either.
// v12: its colours are `var(--gl-*)` from theme.ts; `show` sets its `data-theme`, read at every
// show, so it follows the site's theme like the popup. Task 5: a 2 px Strong focus ring, at least 24 × 24.

import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import { glossMark } from './mark';
import { themeCss, type ThemeName } from './theme';

const STYLE = `
  .explain-button {
    position: fixed;
    display: none;
    z-index: 2147483647;
    box-sizing: border-box;
    height: 28px;
    min-width: 28px;
    gap: 6px;
    padding: 0 12px;
    font-family: system-ui, sans-serif;
    font-size: 13px;
    font-weight: 600;
    line-height: 1;
    border: 1px solid var(--gl-control-border);
    border-radius: 999px;
    background: var(--gl-strong);
    color: var(--gl-strong-text);
    cursor: pointer;
    box-shadow: 0 2px 8px var(--gl-shadow);
  }
  .explain-button:hover {
    background: color-mix(in srgb, var(--gl-strong) 85%, var(--gl-surface));
  }
  .explain-button:focus-visible {
    outline: 2px solid var(--gl-strong);
    outline-offset: 2px;
  }
  .explain-button.visible {
    display: inline-flex;
    align-items: center;
  }
  .explain-button svg {
    flex: none;
  }
`;

export interface ExplainButtonHandle {
  show(rect: DOMRect, theme: ThemeName): void;
  hide(): void;
  /** The shadow host, so selections inside our own UI can be ignored. */
  hostElement(): HTMLElement | null;
}

export async function createExplainButton(
  ctx: ContentScriptContext,
  onClick: () => void,
): Promise<ExplainButtonHandle> {
  let buttonEl: HTMLButtonElement | null = null;
  let hostEl: HTMLElement | null = null;

  const ui = await createShadowRootUi(ctx, {
    name: 'highlight-explainer-button',
    position: 'inline',
    anchor: 'body',
    css: `${themeCss()}\n${STYLE}`,
    onMount(container, shadow) {
      hostEl = shadow.host as HTMLElement;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'explain-button';
      button.setAttribute('data-theme', 'light');
      // The mark is decoration: the accessible name stays "Explain".
      const mark = glossMark(16);
      mark.setAttribute('aria-hidden', 'true');
      mark.setAttribute('focusable', 'false');
      button.append(mark, 'Explain');
      // Without this, the browser collapses the page's text selection on mousedown
      // (because the button sits outside the selected range), which would wipe the
      // selection before the click handler below ever runs.
      button.addEventListener('mousedown', (event) => event.preventDefault());
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        onClick();
      });
      container.append(button);
      buttonEl = button;
    },
  });
  ui.mount();

  // Escape hides the button (live check B10: on the Gemini app it did not). Listened for on window in
  // the CAPTURE phase, which runs before every page listener except a window-capture one the page
  // registered before us (we load at document_idle), so a site that stops Escape on its way down
  // can't hide it from us. Only hides: no preventDefault, no stopPropagation, the selection is left alone, and the
  // page still gets its Escape. Skipped while an IME is composing (Escape cancels the composition).
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && !event.isComposing) buttonEl?.classList.remove('visible');
  };
  window.addEventListener('keydown', onKeyDown, true);
  ctx.onInvalidated?.(() => window.removeEventListener('keydown', onKeyDown, true));

  return {
    show(rect: DOMRect, theme: ThemeName) {
      if (!buttonEl) return;
      buttonEl.setAttribute('data-theme', theme);
      buttonEl.style.top = `${rect.bottom + 6}px`;
      buttonEl.style.left = `${rect.left}px`;
      buttonEl.classList.add('visible');
    },
    hide() {
      buttonEl?.classList.remove('visible');
    },
    hostElement: () => hostEl,
  };
}
