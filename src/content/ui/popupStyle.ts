// The popup's CSS (v12, plan section 12; spec "Size, shape and text", "Body", "Footer"). Every
// colour is a `var(--gl-*)` from theme.ts (popup.test.ts checks it, and theme.test.ts scans this
// folder for colour literals). Sizes: body 15 px at 1.55, inner padding 16 px, buttons 28 px tall.
// The width and the maximum height come from placement.ts at open.
//
// Not here yet, on purpose (later v12 tasks): the open and close motion and the reduce-motion rules,
// the focus ring, the bottom fade and the "↓ New" pill (Task 5); the grip and dragging (Task 9).

export const POPUP_STYLE = `
  .popup {
    position: fixed;
    display: none;
    flex-direction: column;
    overflow: hidden;
    z-index: 2147483647;
    box-sizing: border-box;
    background: var(--gl-surface);
    color: var(--gl-text);
    border: 1px solid var(--gl-border);
    border-radius: 12px;
    box-shadow: 0 8px 30px var(--gl-shadow);
    font-family: system-ui, sans-serif;
    font-size: 15px;
    line-height: 1.55;
  }
  .popup.visible { display: flex; }
  .popup [hidden] { display: none !important; }

  .popup-button {
    box-sizing: border-box;
    height: 28px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font: inherit;
    font-size: 14px;
    font-weight: 500;
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
  }

  .popup-header {
    flex: none;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 10px 10px 16px;
    border-bottom: 1px solid var(--gl-border);
  }
  .popup-mark { flex: none; }
  .popup-title { font-size: 16px; font-weight: 600; line-height: 1.2; }
  .popup-badge {
    padding: 3px 8px;
    border-radius: 999px;
    background: var(--gl-soft);
    color: var(--gl-muted);
    font-size: 13px;
    line-height: 1.2;
    white-space: nowrap;
  }
  .popup-actions { margin-left: auto; display: flex; align-items: center; gap: 4px; }
  .popup-simpler {
    padding: 0 14px;
    border: 1px solid var(--gl-control-border);
    border-radius: 999px;
    background: transparent;
    color: var(--gl-text);
  }
  .popup-simpler:disabled { color: var(--gl-muted); border-color: var(--gl-border); cursor: default; }
  .popup-close, .popup-info {
    flex: none;
    padding: 0;
    border: none;
    border-radius: 999px;
    background: transparent;
    color: var(--gl-muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }
  .popup-close { width: 28px; height: 28px; }
  .popup-info { min-width: 24px; height: 24px; margin-left: -4px; gap: 4px; }
  .popup-info:has(.popup-context-more:not([hidden])) { padding-right: 6px; }
  .popup-info:disabled { cursor: default; }
  .popup-simpler:hover:not(:disabled), .popup-close:hover, .popup-info:hover:not(:disabled) {
    background: var(--gl-surface-2);
  }
  .popup-close:hover { color: var(--gl-text); }

  .popup-quote {
    flex: none;
    margin: 16px 16px 0;
    padding: 8px 12px;
    border-radius: 8px;
    background: var(--gl-surface-2);
    color: var(--gl-muted);
    font-size: 14px;
    line-height: 1.4;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .popup-quote::before { content: '\\201C'; }
  .popup-quote::after { content: '\\201D'; }

  .popup-thread {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
    overflow-y: auto;
    overscroll-behavior: contain;
    position: relative;
    padding: 16px;
    scrollbar-width: thin;
    scrollbar-color: transparent transparent;
  }
  .popup-thread:hover { scrollbar-color: var(--gl-border) transparent; }
  .popup-thread > * { flex: none; }
  .popup-answer { overflow-wrap: anywhere; }
  .popup-answer.stale { opacity: 0.45; }
  .popup-answer p, .popup-answer ul, .popup-answer ol, .popup-answer pre, .popup-answer blockquote,
  .popup-answer table, .popup-answer h1, .popup-answer h2, .popup-answer h3, .popup-answer h4 {
    margin: 0 0 0.65em;
  }
  .popup-answer h1, .popup-answer h2, .popup-answer h3, .popup-answer h4 { font-size: 1em; font-weight: 600; }
  .popup-answer ul, .popup-answer ol { padding-left: 1.4em; }
  .popup-answer > :first-child { margin-top: 0; }
  .popup-answer > :last-child { margin-bottom: 0; }
  .popup-answer a { color: inherit; }
  .popup-answer code {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 0.88em;
    padding: 0.1em 0.3em;
    border-radius: 4px;
    background: var(--gl-surface-2);
  }
  .popup-answer pre {
    padding: 10px 12px;
    border-radius: 8px;
    background: var(--gl-surface-2);
    overflow-x: auto;
    line-height: 1.45;
  }
  .popup-answer pre code { padding: 0; background: transparent; font-size: 0.88em; }
  .popup-answer blockquote { padding-left: 12px; border-left: 3px solid var(--gl-border); color: var(--gl-muted); }

  .popup-skeleton { display: flex; flex-direction: column; gap: 14px; padding: 6px 0; }
  .popup-skeleton-line {
    height: 10px;
    border-radius: 999px;
    background: linear-gradient(90deg, var(--gl-soft) 25%, var(--gl-surface-2) 50%, var(--gl-soft) 75%);
    background-size: 200% 100%;
    animation: gl-shimmer 1.4s linear infinite;
  }
  .popup-skeleton-line:nth-child(2) { width: 92%; }
  .popup-skeleton-line:nth-child(3) { width: 60%; }
  @keyframes gl-shimmer {
    from { background-position: 100% 0; }
    to { background-position: -100% 0; }
  }

  .popup-caret {
    display: inline-block;
    width: 2px;
    height: 1.1em;
    margin-left: 1px;
    vertical-align: text-bottom;
    background: var(--gl-text);
    animation: gl-blink 1s steps(1) infinite;
  }
  @keyframes gl-blink {
    50% { opacity: 0; }
  }

  .popup-loading { color: var(--gl-muted); margin: 0; }
  .popup-error { color: var(--gl-text); margin: 0; }

  .popup-question {
    align-self: flex-end;
    max-width: 85%;
    padding: 8px 12px;
    border-radius: 14px;
    background: var(--gl-soft);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .popup-footer {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 16px 12px;
    border-top: 1px solid var(--gl-border);
  }
  .popup-context { display: flex; align-items: center; gap: 4px; min-width: 0; }
  .popup-context-text {
    flex: 1;
    min-width: 0;
    color: var(--gl-muted);
    font-size: 13px;
    line-height: 1.4;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .popup-context-more {
    color: var(--gl-muted);
    font-size: 13px;
    font-weight: 600;
    line-height: 1.4;
    white-space: nowrap;
  }
  .popup-context-full {
    /* At most 4 lines, then it scrolls: opening the ⓘ never takes more than that from the thread. */
    max-height: calc(4 * 1.45em);
    overflow-y: auto;
    overscroll-behavior: contain;
    color: var(--gl-muted);
    font-size: 13px;
    line-height: 1.45;
    overflow-wrap: anywhere;
  }
  .popup-composer { display: flex; align-items: flex-end; gap: 8px; }
  .popup-input {
    flex: 1;
    box-sizing: border-box;
    resize: none;
    font: inherit;
    font-size: 14px;
    line-height: 1.4;
    padding: 7px 12px;
    border: 1px solid var(--gl-control-border);
    border-radius: 14px;
    max-height: 120px;
    background: var(--gl-surface-2);
    color: var(--gl-text);
  }
  .popup-input:focus { border-color: var(--gl-strong); }
  .popup-input::placeholder { color: var(--gl-muted); }
  .popup-send {
    padding: 0 14px;
    border: 1px solid var(--gl-strong);
    border-radius: 999px;
    background: var(--gl-strong);
    color: var(--gl-strong-text);
  }
  .popup-send:hover:not(:disabled) { background: color-mix(in srgb, var(--gl-strong) 85%, var(--gl-surface)); }
  .popup-send:disabled { opacity: 0.4; cursor: default; }
  .popup-input:placeholder-shown + .popup-send { opacity: 0.4; }
`;
