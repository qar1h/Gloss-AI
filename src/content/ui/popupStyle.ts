// The popup's CSS (v12, plan section 12; spec "Size, shape and text", "Body", "Footer"). Every
// colour is a `var(--gl-*)` from theme.ts (popup.test.ts checks it, and theme.test.ts scans this
// folder for colour literals). Sizes: body 15 px at 1.55, inner padding 16 px, buttons 28 px tall.
// The width, the position and the maximum height come from placement.ts (at open, on a resize or zoom,
// and when the chrome outgrows them; popup.ts). `data-placement` on `.popup` names the mode.
//
// Task 5: opening fades and grows (150 ms), closing fades (100 ms; popup.ts keeps `.closing` on for
// that long); with reduce-motion on nothing moves at all: no open or close motion, the placeholder
// lines still, the caret steady (spec "Body" and "Motion and accessibility"). A 2 px Strong focus
// ring on every control (:focus-visible); every button at least 24 × 24. The thread sits in
// `.popup-body`, which draws a fade at the top edge (under the quote line) and at the bottom edge
// while there is more that way (`more-above` / `more-below`, set by popup.ts), and holds the "↓ New"
// pill over the thread's bottom.
//
// Task 6: the footer row holds the context line and, at its right end, the "Ask a follow-up" pill
// (outlined in controlBorder, like Simplify). The follow-up box is Surface 2 with a controlBorder
// outline, Strong while focused (its 2 px ring drawn over its own edge), and grows with its text to 4
// lines (field-sizing), then scrolls. The Send arrow is a round Strong pill inside the box, at its
// bottom right, faded while it is disabled (an empty box, or an answer still on its way).
//
// Batch A fix, item 7: `.popup-banner-info` is the same box for a reason it can't explain, in the info
// style: the ⓘ icon (muted) and the sentence at normal weight.
//
// Task 7: the error banner (Surface 2, a warning icon, the sentence in bold, a filled Strong pill) and
// the first-run card (the mark, a bold line, a muted line, a filled and an outlined pill), centred.
// `.popup-strong` is the filled Strong pill (Try again, Open settings), `.popup-outlined` the outlined
// one (Get a free key).
//
// Task 9: the header is the drag handle: its text can't be selected, the cursor is an open hand (a
// closed one while dragging); its buttons keep the pointer cursor. The six-dot grip at its left is the
// hint, and the keyboard's way to move it. The bottom-right corner (`.popup-resize`) resizes it.
// `.snapping` glides it back to its highlight (left and top, 150 ms; at once with reduce-motion). A
// sheet (`data-placement="sheet"`) has neither the grip nor the corner, and its header is not a handle.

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
  .popup.visible { display: flex; animation: gl-open 150ms ease-out; }
  .popup.closing { display: flex; animation: gl-close 100ms ease-in forwards; pointer-events: none; }
  @keyframes gl-open {
    from { opacity: 0; transform: scale(0.97); }
  }
  @keyframes gl-close {
    to { opacity: 0; }
  }
  .popup:focus {
    /* The dialog takes focus from a click inside it (popup.ts), never from Tab: no ring around it all. */
    outline: none;
  }
  .popup :focus-visible { outline: 2px solid var(--gl-strong); outline-offset: 2px; }
  .popup [hidden] { display: none !important; }

  .popup-button {
    box-sizing: border-box;
    height: 28px;
    min-width: 28px;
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
    padding: 10px 10px 10px 6px;
    border-bottom: 1px solid var(--gl-border);
    user-select: none;
    -webkit-user-select: none;
    cursor: grab;
    touch-action: none;
  }
  .popup.dragging, .popup.dragging .popup-header, .popup.dragging .popup-grip { cursor: grabbing; }
  .popup-grip {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    margin-right: -4px;
    border-radius: 6px;
    color: var(--gl-muted);
    cursor: grab;
  }
  .popup-grip:hover { color: var(--gl-text); }
  .popup-resize {
    position: absolute;
    right: 0;
    bottom: 0;
    z-index: 3;
    width: 16px;
    height: 16px;
    display: flex;
    align-items: flex-end;
    justify-content: flex-end;
    color: var(--gl-muted);
    cursor: nwse-resize;
    touch-action: none;
  }
  .popup.resizing, .popup.resizing .popup-header { cursor: nwse-resize; }
  .popup[data-placement="sheet"] .popup-grip { display: none; }
  .popup[data-placement="sheet"] .popup-resize { display: none; }
  .popup[data-placement="sheet"] .popup-header { cursor: auto; padding-left: 16px; }
  .popup.snapping { transition: left 150ms ease-out, top 150ms ease-out; }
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
  .popup-simpler:disabled, .popup-simpler[aria-disabled="true"] {
    /* Greyed (while loading, at the simplest level): a dashed, lighter outline and muted words, so it
       reads as unavailable in both modes and not by colour alone. Its tooltip says why. */
    color: var(--gl-muted);
    border-color: var(--gl-border);
    border-style: dashed;
    cursor: default;
  }
  .popup-close, .popup-info {
    flex: none;
    padding: 0;
    border: none;
    border-radius: 999px;
    background: transparent;
    color: var(--gl-muted);
    font: inherit;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }
  .popup-close { width: 28px; height: 28px; }
  .popup-info { min-width: 24px; height: 24px; margin-left: -4px; gap: 4px; }
  .popup-info:has(.popup-context-more:not([hidden])) {
    /* With "+N more" the hover pill is even on both sides; the icon stays where it was without it. */
    padding: 0 6px;
    margin-left: -6px;
  }
  .popup-info:disabled { cursor: default; }
  .popup-simpler:hover:not(:disabled):not([aria-disabled="true"]), .popup-close:hover, .popup-info:hover:not(:disabled), .popup-ask:hover {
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

  .popup-body {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    position: relative;
  }
  .popup-body::before, .popup-body::after {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    z-index: 1;
    pointer-events: none;
    opacity: 0;
  }
  .popup-body::before {
    /* Under the quote line: a line cut by the thread's top edge fades out instead of showing half. */
    top: 0;
    height: 24px;
    background: linear-gradient(180deg, var(--gl-surface) 45%, transparent);
  }
  .popup-body::after { bottom: 0; height: 28px; background: linear-gradient(180deg, transparent, var(--gl-surface)); }
  .popup-body.more-above::before, .popup-body.more-below::after { opacity: 1; }
  .popup-body:has(> .popup-thread:focus-visible)::before, .popup-body:has(> .popup-thread:focus-visible)::after {
    /* The thread has the keyboard: its whole ring shows, uncovered by the fades. */
    opacity: 0;
  }
  .popup-new {
    position: absolute;
    left: 50%;
    bottom: 10px;
    z-index: 2;
    transform: translateX(-50%);
    gap: 4px;
    padding: 0 12px;
    border: 1px solid var(--gl-strong);
    border-radius: 999px;
    background: var(--gl-strong);
    color: var(--gl-strong-text);
    font-size: 13px;
    box-shadow: 0 2px 8px var(--gl-shadow);
  }
  .popup-new:hover { background: color-mix(in srgb, var(--gl-strong) 85%, var(--gl-surface)); }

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
  .popup-thread:focus-visible {
    /* Chrome lets Tab reach a scrolling box (to scroll it by keys): its ring goes inside, as the
       popup's edge would cut an outer one. */
    outline-offset: -2px;
  }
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

  .popup-strong {
    padding: 0 14px;
    border: 1px solid var(--gl-strong);
    border-radius: 999px;
    background: var(--gl-strong);
    color: var(--gl-strong-text);
  }
  .popup-strong:hover { background: color-mix(in srgb, var(--gl-strong) 85%, var(--gl-surface)); }
  .popup-outlined {
    padding: 0 14px;
    border: 1px solid var(--gl-control-border);
    border-radius: 999px;
    background: transparent;
    color: var(--gl-text);
    text-decoration: none;
  }
  .popup-outlined:hover { background: var(--gl-surface-2); }

  .popup-banner {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 12px 14px;
    border-radius: 10px;
    background: var(--gl-surface-2);
    color: var(--gl-text);
  }
  .popup-banner-icon { flex: none; margin-top: 4px; }
  .popup-banner-content { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 10px; }
  .popup-banner-text { margin: 0; font-weight: 600; color: var(--gl-text); overflow-wrap: anywhere; }
  .popup-banner-info .popup-banner-icon { color: var(--gl-muted); }
  .popup-banner-info .popup-banner-text { font-weight: 400; }

  .popup-first-run {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    padding: 12px 8px 4px;
    text-align: center;
    color: var(--gl-text);
  }
  .popup-first-run-mark { flex: none; margin-bottom: 8px; }
  .popup-first-run-title { margin: 0; font-size: 16px; font-weight: 600; line-height: 1.35; color: var(--gl-text); }
  .popup-first-run-sub { margin: 0; font-size: 14px; line-height: 1.45; color: var(--gl-muted); }
  .popup-first-run-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 12px; }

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
    container-type: inline-size;
  }
  .popup-footer-row { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .popup-context { flex: 1 1 auto; display: flex; align-items: center; gap: 4px; min-width: 0; }
  .popup-ask {
    flex: none;
    margin-left: auto;
    gap: 6px;
    padding: 0 12px 0 10px;
    border: 1px solid var(--gl-control-border);
    border-radius: 999px;
    background: transparent;
    color: var(--gl-text);
  }
  .popup-context-text {
    flex: 1;
    min-width: 0;
    color: var(--gl-muted);
    font-size: 13px;
    line-height: 1.4;
    /* At the default width: up to two lines, then the ellipsis (G2). In a narrower popup it has its own
       row, in full (P13, below). The footer is measured (offsetHeight) at open and on every re-place, so
       no number of lines clips the thread below its minimum. */
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    overflow: hidden;
    overflow-wrap: anywhere;
    text-overflow: ellipsis;
  }
  /* P13: a popup narrower than the default 420 px (386 px here, inside the borders and the padding). The
     pill took most of the row and the line was cut to "Whole chat / · 6…"; now the line is a row of its
     own, in full, and the pill is on the row below. By the popup's width, not the window's. */
  @container (max-width: 385px) {
    .popup-footer-row { flex-wrap: wrap; }
    .popup-context { flex-basis: 100%; }
    .popup-context-text { -webkit-line-clamp: none; }
  }
  /* No room for the whole line on its side of the highlight (popup.ts, fitFooter): it scrolls, at least two
     lines high. "tight": not even that fits above the button, so both share the row, the button as its icon. */
  .popup-context-text.capped {
    display: block;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
  }
  .popup-footer.tight .popup-footer-row { flex-wrap: nowrap; }
  .popup-footer.tight .popup-context { flex-basis: auto; }
  .popup-footer.tight .popup-ask { padding: 0 8px; }
  .popup-footer.tight .popup-ask span {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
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
  .popup-composer { position: relative; }
  .popup-input {
    display: block;
    width: 100%;
    box-sizing: border-box;
    resize: none;
    font: inherit;
    font-size: 14px;
    line-height: 1.4;
    /* Room on the right for the Send arrow; one line high at first, up to 4, then it scrolls. */
    padding: 8px 44px 8px 12px;
    border: 1px solid var(--gl-control-border);
    border-radius: 14px;
    field-sizing: content;
    min-height: calc(1.4em + 18px);
    max-height: calc(4 * 1.4em + 18px);
    overflow-y: auto;
    scrollbar-width: thin;
    background: var(--gl-surface-2);
    color: var(--gl-text);
  }
  .popup-input:focus { border-color: var(--gl-strong); }
  .popup-input:focus-visible {
    /* The ring lies over the box's own edge: one 2 px Strong outline, not a border plus a ring. */
    outline-offset: -1px;
  }
  .popup-input::placeholder { color: var(--gl-muted); }
  .popup-send {
    position: absolute;
    right: 5px;
    bottom: 5px;
    width: 28px;
    padding: 0;
    border: 1px solid var(--gl-strong);
    border-radius: 999px;
    background: var(--gl-strong);
    color: var(--gl-strong-text);
  }
  .popup-send:hover:not(:disabled) { background: color-mix(in srgb, var(--gl-strong) 85%, var(--gl-surface)); }
  .popup-send:disabled { opacity: 0.35; cursor: default; }

  @media (prefers-reduced-motion: reduce) {
    .popup.visible, .popup.closing { animation: none; }
    .popup.closing { display: none; }
    .popup-skeleton-line { animation: none; }
    .popup-caret { animation: none; }
    .popup.snapping { transition: none; }
  }
`;
