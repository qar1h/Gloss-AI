# v12: Popup UI Improvements — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (chosen 2026-12-13: a fresh implementer and a fresh reviewer per task) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The popup gets the final v12 design: a grey-only light/dark theme that matches the chat site, a header you can drag by, the Gloss-AI logo C mark, a quote of what you highlighted, a follow-up box that appears only when you ask, calm loading and streaming states, plain-language error banners and a first-run card. It also opens beside the answer when there is room, never runs off screen, follows the highlighted text when the page scrolls, closes on an in-app chat switch, keeps the Explain button clear of each site's own selection chip, and sends whole formulas as TeX inside mixed selections.

**Architecture:** Every behaviour is a pure decision function with unit tests (theme, placement, drag bounds, follow-on-scroll, chat switch, error kind, error copy, button placement, highlight text, footer line), and a thin layer of wiring calls it. The per-click wiring moves out of `src/content/index.ts` into a tested session module first (D8). Colours live in one token module, written into the shadow roots as CSS variables, so no colour appears anywhere else in the code. The only site-specific change is reading each site's selection chip, from captured fixtures.

**Tech Stack:** TypeScript (strict), WXT, vitest + linkedom, Playwright (interactive probes only). No new dependency.

**Spec:**
- `CLAUDE.md` → "v12: Popup UI improvements" (the backlog and the T3 notes).
- **`docs/superpowers/v12-ui-spec/2026-12-13-v12-popup-ui-design.md` and `v12-ui-images/` (the final UI spec).** Every "My pick" and "Decided" line in it is a requirement. Where its table and its pictures differ, see "Conflicts with the spec".
- The v10 plan's "Final review" deferred minors (`docs/superpowers/plans/2026-10-19-highlight-explainer-v10.md`).
- The user's answers of 2026-12-13 (D1–D12 and the new work items 1–5).

## Global Constraints

- Build only v12. v1–v11 behaviour stays the same everywhere this plan does not change it on purpose.
- No new dependency. No new permission. "Open settings" goes through the background worker. The theme setting is one new `chrome.storage.local` key (`local:theme`); no existing key, IndexedDB name or Web Lock name changes.
- **All site selectors live in `src/sites/`, read from captured fixtures, never guessed.** The selection chips are captured first (Phase 0, P2).
- **A site signal that might misfire may only drive a note or the look, never content.** Applied here: a chip selector only moves our button. The page-background reading only picks light or dark. A chat-switch signal only closes the popup.
- **No accent colour anywhere** (spec, "Decided"). Every colour comes from the token table in `src/content/ui/theme.ts`; a test fails if any other file in `src/content/ui/` contains a colour literal.
- Model output still goes through `marked` + `DOMPurify`. Every error sentence, label, quote and raw detail goes in with `textContent`. **Raw API responses never appear in the popup**, only in the console.
- User-visible strings say "the Gemini API" (our LLM) or "the Gemini app" (the site), never bare "Gemini" (guarded by `src/naming.test.ts`).
- Prompt assembly, retrieval and indexing are unchanged, except the highlight text of a mixed formula selection (item 6).
- One Gemini call per press: Try again is one call, sent only on a press.
- The chosen defaults (k = 8, the 6000 budget, the 180-word ceiling, the 3000 thread budget, 2 nearby messages) are not touched.
- **Every task ends with the full suite green, including `src/sites/claude.golden.test.ts` unchanged (B1/B2 golden).** Tests run from PowerShell: `npm test` (through Git Bash vitest fails with "reading 'config'"), `npm run compile` and `npm run build` (the build ends with the noncharacter check).
- After every extension reload, reload the chat tab before testing (stale content script).
- Fixtures: throwaway chats only, saved by download (no editor), untracked until scanned for personal data.

## Decisions (answered 2026-12-13)

| # | Decision | Answer |
|---|---|---|
| D1 | Where the popup opens | **C**: beside the answer when the margin has room, else below the highlight (above when below has no room) |
| D2 | Narrow windows | **A below 720 px** (70 % of the width), **B below 480 px** (sheet docked to the bottom, or to the top when the highlight is in the bottom half; no drag) |
| D3 | When the page scrolls | **A**: the popup follows the highlight. Once the highlight is off screen, a fresh popup closes and a kept one docks to the edge. A **moved** popup stays put and never closes on scroll (spec). |
| D4 | In-app chat switch | **A**: always close, even when kept or moved |
| D5 | Explain button vs the site's chip | **A**: today's spot, moved only when a chip is measured there. Final form from P2 (2026-12-13) in section 2: all three sites get a chip reader; only the Gemini app's chip was seen overlapping. |
| D13 | The Explain button when the page scrolls (new, from P3) | **A** (2026-12-13): it follows the selection, and hides while the selection is off screen, coming back when it returns (as the ChatGPT and Gemini app chips do) |
| D6 | Error wording | my picks (section 5), adjusted where the spec's pictures fix the text |
| D7 | First run | **A + C**: the first-run card, and the options page in its own tab |
| D8 | Session module | accepted |
| D9 | v10 leftovers | accepted: M1, M2, M4, M5, M8, M9 |
| D10 | Retry 500/503 | accepted, at most 2 retries |
| D11 | Options page in a tab | accepted |
| D12 | Partly covered formula | **A**: its selected text stays raw; whole formulas are replaced |
| Exec | Execution | a fresh implementer + a fresh reviewer per task |

## Conflicts with the spec (resolved 2026-12-13)

Where the spec disagrees with itself, with the earlier plan or with CLAUDE.md, and which way the plan goes. **All approved on 2026-12-13, with three changes by the user: 1 (Simplify is the outlined pill), 15 (the logo files moved) and 17 (a control-border colour).**

1. **Simplify's look:** the spec's table says "plain text button, outline on hover", but every picture shows an outlined pill. **Decided (user): the outlined pill from the pictures,** outlined in the control border (conflict 17).
2. **Simplify on the error popup:** picture 08 shows Simplify in the header of a failed first explanation, but there is nothing to simplify there. Today (v9, checked live) it is hidden. **The plan keeps it hidden.**
3. **Loading state:** picture 02 shows Simplify enabled-looking. **The plan shows it greyed with its tooltip,** as today, and as the spec says for the simplest level.
4. **The Send arrow:** the spec says it "stays faded until you type", but picture 06 (box open, empty, after one question) shows it filled. **The plan follows the text:** faded whenever the box is empty.
5. **Max height in narrow windows:** the earlier plan's D2 A capped the height at 45 % of the window; the spec says 60 % (never more than 560 px) everywhere. **The plan follows the spec: 60 %.** The sheet (below 480 px) has no height in the spec; **the plan keeps 40 %** of the window.
6. **Width:** the earlier plan used 460 px; the spec says 420 px. **420 px.**
7. **The quote line:** the spec's pick (b) is "one line under the header" (always), and your note says "visible once moved". Pictures 03–07 and 10–11 show it always; 02 (loading), 08 (error) and 09 (first run) don't. **The plan shows it from streaming on, in every state that has an answer, moved or not; not while loading, on an error or on the first-run card.** It shows the selection's own text as you saw it (cut with …), not the TeX sent for a formula.
8. **Escape and the new follow-up box.** Today Escape in the box closes the whole popup (draft lost). The spec says an empty box closes on Escape and a box with text stays open. **The plan:**
   - Escape in an empty box that was never sent from: closes the box, not the popup.
   - Escape in a box with text: does nothing (the draft is kept).
   - Escape in an empty box after you have sent a question: closes the popup, since the box now stays open for good.
   - Escape anywhere else in the popup: closes the popup (unchanged).
9. **Errors with no fixing action.** The spec says an error banner has "one button that fixes the problem", but `blocked` and `connection-lost` have nothing a button can fix. **The plan shows those banners with no button.** For connection-lost, the sentence says to reload the tab, rather than giving the popup a button that reloads your chat page.
10. **Where a failed follow-up or failed Simplify shows its banner.** The spec puts error banners at the top of the body. A failed follow-up's banner at the top of a long thread would be off screen, which v9 found makes a press look ignored. **The plan:** the first explanation's error at the top of the body (as in picture 08); a failed Simplify's banner right above the answer it was about; a failed follow-up's banner at the end of the thread, scrolled to. All three use the same banner style.
11. **Is a moved popup kept for outside clicks?** The spec says a moved popup "never closes on its own when the page scrolls", but doesn't mention clicks elsewhere on the page. **The plan treats moving as keeping** (like typing in v10): outside clicks and page Escapes don't close it. D4 still closes it on a chat switch, as you said.
12. **Resizing (spec pick b; changed by the user 2026-12-19).** The spec doesn't say whether a resized popup still follows its highlight. **The plan:** resizing alone doesn't stop following, and it doesn't make the popup kept. ~~The size lasts until the popup closes (not remembered).~~ **Changed by the user 2026-12-19: the size set with the corner handle is REMEMBERED and used for every later popup:**
    - **Storage:** one size for all sites and tabs, in a new item `local:popupSize` (`{ width, height }` in CSS px, or unset). Saved once, when a resize ends (pointerup), never during the drag. Nothing else is stored. A bad or missing value is the default size.
    - **Width:** a remembered width is the popup's width. **Height:** a remembered height is the popup's MAXIMUM height (a short answer stays short; a longer one grows to it, then the thread scrolls). While the corner is dragged, the box follows the pointer exactly; on release the dragged height becomes this popup's maximum at once (a short answer shrinks to its content, a long one fills to it and scrolls; the width stays exact), and in every later popup the height is a maximum. ~~Keeps that box on release until its next re-place (no jump).~~ (Controller ruling reversed in Task 9 fix round 1, review M1, from the user's words "while the reader is actively resizing".)
    - **Only an axis the reader dragged is remembered (controller ruling, Task 9 fix round 1, review I1).** On pointerup, a height is saved only if the vertical drag moved at least 4 px (`DRAG_THRESHOLD`); otherwise the previously saved height is kept, or, when none is saved, the default maximum for the current window (min(60 % of the window, 560)). The same for the width (else the saved width, or the default width). Neither axis 4 px or more: nothing is saved. The stored shape stays `{ width, height }`. A size that is not usable (under 280 × 200, possible only in a window under 216 px tall) is never saved, nor kept in the tab's copy (review M2). A resize ended by `pointercancel` (not pointerup) is not saved (review M8, kept as is).
    - **Clamped to the current window:** minimum 280 × 200 px, maximum the window minus 8 px margins. A clamp is for that open only and never overwrites the saved size. The footer is never clipped: under chrome + 80 px the max height grows to it, within the window. The sheet (under 480 px) ignores the remembered size and keeps it for later. No resize handle on the sheet.
    - **Placement:** the D1 rules apply with the remembered size. Resizing still doesn't stop following and doesn't make the popup kept. A snap back keeps the size.
    - **Reset:** a double-click on the resize handle puts the default size back and clears `local:popupSize` (ignored while a resize is in progress, and right after one ends). The options page has a "Reset popup size" button, disabled when nothing is saved, which follows changes made from a popup while it is open.
    - An open popup in another tab doesn't change live; the new size applies from its next open.
13. **Theme detection** (spec pick a) reads "the page's background colour". **Corrected after P5 (2026-12-13):** the first draft took the first non-transparent background, and on a claude.ai own message in dark mode that is a 5 % white overlay (`hsl(none 0% 100% / 0.05)`), so it read LIGHT on a dark page. Now every CSS colour syntax is parsed by the browser itself, and translucent layers are composited over the first opaque layer beneath them (section 9). It stays generic, with no site selector. The setting's Auto means "match the site"; Light and Dark force a mode.
14. **The Explain button's position:** picture 01 shows it below the selection's middle, while D5 A keeps today's spot (below the selection's start). **The plan follows D5;** P2 may move it.
15. **The logo files (done 2026-12-13):** option C's files now sit directly in `public/icon/` (`gloss.svg`, `gloss-light.svg`, `icon-16/32/48/128.png`), and `public/icon/Gloss-AI-logo/` (options A and B) is deleted, so neither is shipped or committed. WXT doesn't discover icons named `icon/icon-<size>.png`, so `wxt.config.ts` lists them for `icons` and `action.default_icon` (the built manifest was checked). **The mark copies the path data of `public/icon/gloss.svg` into code** (`src/content/ui/mark.ts`): the speech bubble and the highlighted line, without the rounded tile, in `currentColor`. So nothing is fetched at runtime.
16. **Web Store listing and README** (the spec's "Name and logo" section): CLAUDE.md's hard constraint still says no Web Store publishing, and the repo has no README. **Nothing in v12 touches either;** they belong to publishing prep.
17. **Border contrast.** Every text pair in the spec's palette passes 4.5:1 (the lowest is dark muted text on Surface 2, 5.27:1). The spec's Border grey is only 1.43:1 (light) and 1.68:1 (dark) on Surface. **Decided (user): a new `controlBorder` token** outlines everything you click or type in (the Simplify pill, the Ask a follow-up pill, the Get a free key pill, the follow-up box when not focused), and it must reach **at least 3:1 against both Surface and Surface 2** in its mode:
    - light `#878C93`: 3.39:1 on `#FFFFFF`, 3.10:1 on `#F4F5F7` (the user's value);
    - dark `#808387`: 3.66:1 on `#2B2C31`, 3.11:1 on `#36373D`. Chosen the same way: the lightest neutral grey, with the palette's slight cool tint, that clears 3:1 on both dark surfaces with the same small margin as light.

    The soft Border stays for dividers and the popup's edge. The contrast test **fails** if `controlBorder` drops under 3:1 on either surface.

---

## 1. Popup positioning (the deferred T3 item; D1 C, D2 A/B)

### What is wrong now

- **v10 live check L3 (T3) was partial:** some placements still overflow; which edge, and when, was never written down.
- **Narrow windows (2026-12-12):** at about 555–600 px the popup covered most of the answer: `width = min(460, viewport.width - 32)` is 83 % of a 555 px window, up to 600 px tall.
- **P1 in a narrow window (2026-12-13, 635 × 618, dark): no overflow, but cramped.** The Gemini app: a middle line (selection top about 250) opened below, 460 × 333, header 44, thread 170, footer 119, so the thread showed about 5 lines; a bottom line opened above, 460 × 467, thread 303. ChatGPT: a middle line (selection top about 277) opened below, 460 × 307, thread 144, about 4 lines. At this width the popup covered the Gemini app's top bar and most of its composer. The header and footer take 163 px whatever the window size; the hidden follow-up box (section 11) is what shrinks the footer.
- **Candidate causes, from reading the code (P1 tells them apart):**
  1. The footer clips itself when the room is near `MIN_USABLE_HEIGHT` (160 px).
  2. `window.innerWidth/innerHeight` include the scrollbar.
  3. The popup is placed once, at open (no resize, zoom or pinch).
  4. The anchor rect is from the last selection change, not the click.

### What is built

- **Size (spec):** 420 px wide; max height 60 % of the window, never more than 560 px; corners 12 px; padding 16 px.
- **D1 C:** beside the answer (right side first, then left) when the margin next to the message element is at least 420 px + 2 × 8 px, level with the highlight. The message's rect comes from the element the adapter already returns, so no new selector is needed. Otherwise below the highlight's last line, or above it when below has less than the popup's minimum height.
- **D2:**
  - Below 720 px: width `max(280, 70 %)` of the window, same rules.
  - Below 480 px: a sheet the full width minus 8 px margins, 40 % of the window's height, docked to the bottom edge, or to the top when the highlight is in the bottom half. No drag grip, no resize.
- **Fixes in every mode:**
  - the anchor rect is read at click time;
  - `clientWidth/clientHeight` are used (no scrollbar);
  - the minimum height on a side is the measured header + footer + `MIN_THREAD_HEIGHT` (80 px, a named constant), so the footer is never clipped and the thread always gets at least that much. The footer is measured as it is at open, with the follow-up box hidden;
  - the popup is placed again on `resize` and `visualViewport` `resize`, at most once per frame.

### Tests

- Unit (`placement.test.ts`):
  - "beside the answer when the margin fits 420 px";
  - "below when it doesn't";
  - "a 555 × 800 window gives a 389 px popup";
  - "below 480 px it is a sheet, at the top when the highlight is in the bottom half";
  - "max height is 60 % and never above 560";
  - "the footer is never clipped";
  - "client width, not inner width";
  - "a 360 × 400 window keeps the whole popup on screen";
  - "P1's narrow cases (635 × 618; the Gemini app, selection top 250; ChatGPT, selection top 277): the popup is 70 % of 635 (444.5 px) wide and goes below, and the thread gets the room left after the measured header and footer, never less than `MIN_THREAD_HEIGHT`" (one case per site, from P1's numbers);
  - v10's cases kept.
- Live: V12-P1 to V12-P8.

---

## 2. The Explain button and each site's selection chip (D5 A)

### What is wrong now

The Gemini app's "Ask Gemini", ChatGPT's "Ask ChatGPT" / "Comment" and claude.ai's "Reply" / "Read aloud" appear on a selection. Our button always goes 6 px under the selection's start, so one sometimes covers the other (v11 live test). **No fixture shows any chip** (the "Read aloud" in `claude-conversation-2026-12.html` is the message action bar), so P2 measures where each chip appears and when.

### What is built

**Measured in P2 (2026-12-13), fixtures `claude-chip.html`, `chatgpt-chip.html`, `gemini-app-chip.html`:**

| Site | Chip | Where | Overlap with Explain? |
|---|---|---|---|
| claude.ai | `div[data-selection-tooltip]` > `[role="toolbar"][aria-label="Selection actions"]` ("Reply", "Read aloud"), fixed, last child of `<body>`, 204 × 36 | about 44 px above the selection; hides on scroll | none seen |
| ChatGPT | `div.z-floating-chat-annotation` (fixed) > `div[role="presentation"]` ("Ask ChatGPT", "Comment"), in the last child of `<body>`, 170 × 30 | about 38 px above the first selected line, left-aligned to the selection start; appears about 320 ms after mouseup; follows on scroll | none seen (light and dark) |
| the Gemini app | `highlight-to-ask-menu` > `gem-button` > `button[aria-label="Ask Gemini about highlighted text"]`, in a fixed overlay container, 136 × 48 | centred on the selection; **above** for a line near the bottom, **below** for a one-word or three-line selection higher up; follows on scroll | **yes, when it is below: our button sits on top of it** (light and dark) |

**What is built:**
- `SiteAdapter.getSelectionChipRects?()` on all three sites, though only the Gemini app was seen overlapping, because the other chips may flip below near the top of the window the way the Gemini app's does. Each returns the visible chip's rect, and a rect with zero size is ignored:
  - claude.ai: `[data-selection-tooltip] [role="toolbar"]`;
  - ChatGPT: `.z-floating-chat-annotation [role="presentation"]`. This is the weakest anchor, a named styling class, since the chip has no data attribute; if it stops matching, the button falls back to today's spot;
  - the Gemini app: `highlight-to-ask-menu button`, a custom element (the OLD layout; the 2026-12 layout's chip is a portal, see Task 12 step 1);
  - the Gemini app, 2026-12 layout (built in Task 12): `[data-base-ui-portal] > [role="presentation"][data-side] > [role="toolbar"]`. The whole path is required, because such portals also hold tooltips and source popovers. Both Gemini selectors are read on every page (a page shows one).
- Pure `placeExplainButton` tries, in order: below the start, below the end, above the start, above the end. It takes the first spot that overlaps no chip (with a 4 px gap) and stays on screen. If every spot is blocked, or no chip is found, it uses today's spot.
  - **Added in Task 12 (2026-12-22):** when all four are blocked, it tries beside each chip in the same two rows (below first; right of the chip, then left), before today's spot. Near the window's top or bottom only one side has room, and a centred chip on that side blocked all four spots there (checked in Chromium: the button ended up on the chip). Sideways the button is always kept 8 px inside the window.
  - **For the user to confirm (both departures from "today's spot", Task 12):**
    - **With no chip, a selection near the window's bottom now gets the button ABOVE it.** When there is no room under the selection (its bottom within about 34 px of the window's bottom), the button goes above the selection instead of 6 px under it and partly off screen. Everywhere else, with no chip, it is exactly today's spot.
    - **With all four spots blocked, the spots beside the chip are tried** (in the same two rows, below first), before today's spot.
    - **The last resort changed too (fix rounds 2 and 3, M6, M7):** the button is never placed on the selected words or within 6 px of them. When no spot fits, today's spot (6 px under the selection) is used only if it lies inside what the page shows (the window, and the chat's scroll box on a page that does not scroll with the window); it is never moved. Otherwise the button is hidden, rather than drawn on the words or over the site's header or composer. So a selection taller than the window, or one at the very bottom of the chat box with the site's chip filling the row above it, shows no button until it is scrolled into a spot with room (before Task 12 such a button was off screen, below the selection).
- **Fix round 1 (Task 12 review, 2026-12-22):**
  - A kept range that collapsed, or whose words left the page (a re-render or a chat switch; neither fires a selectionchange), is a full hide: the observer and listeners are let go, and the next selection shows the button again (M1).
  - "Off screen" also means outside the visible area of the selection's scrolling containers (found generically; looked up once per selection). **Fix round 2 (I1, M5):** every ancestor counts whose computed overflow-y is auto or scroll AND that has more than 1 px to scroll (a sideways-only code block reports 1 px of rounding at many scales and zooms), and the words must be inside the intersection of all their visible areas. For placing the button the bands are tried tightest first, widening by dropping the nearest scroller, so a small inner code box never puts the button on the selected words. **Fix round 3 (I2):** when the window scrolls the page (the document is more than 1 px taller than the window, and neither the root nor `<body>` hides its overflow), the window is the outermost scroller and the last band, so a selection in a code box on such a page gets the button outside the box, as before Task 12. On a page that does not scroll with the window (the chat layouts), the chat box stays the last band, so the button never goes over the composer. The button hides while its words are scrolled under a header or composer that sits outside that box, and while its words are inside the box a spot for the button must be inside it too (so a last line just above the composer gets the button above it) (M2). A header laid OVER the scroller (fixed on top of it) is not caught by this. The popup's Task 10 rule is unchanged.
- **No guessed delays:** while our button is visible, a `MutationObserver` on `<body>` (child list and subtree, plus `style`/`class` attributes) places it again, at most once per frame. It disconnects when the button hides. That covers ChatGPT's chip arriving about 320 ms late and any chip that flips.
- **On scroll (D13 A, from P3):** today the button stays at a fixed screen spot and ends up over unrelated text (all three sites). Now it follows the selection's kept `Range`, placed again at most once per frame by the same capture-phase scroll listener as section 4. It hides while the selection is off screen (or its range has collapsed) and comes back when it returns.
- **On zoom and resize (from the Task 3 live run, 2026-12-14):** the button is also placed again when the window resizes or the page zoom changes (a zoom change fires `resize`). Seen live: after 100 % → 200 % with a selection showing, the button stayed at its old screen spot, over the Gemini app's composer. Live V12-B6; the popup's own re-place on zoom is Task 8 (V12-P9).
- The chip can only move our button.
- **The button's new look (spec):** a solid pill in the Strong colour with the Gloss mark and "Explain", 28 px tall, following the site's theme (Task 3).

### Tests

- Unit (`buttonPlacement.test.ts`): "no chip → today's spot"; "a chip there → the next free spot"; "all blocked → today's spot"; "stays on screen at each edge".
- Per adapter, against the P2 fixture: "finds the chip" and "every existing fixture finds none"; "a zero-size chip is ignored".
- `explainButton.test.ts`: "a chip added after the button shows moves the button (mutation observer)"; "the observer disconnects when the button hides"; "follows the selection on scroll", "hides while the selection is off screen and comes back", "a collapsed range hides it" (D13 A).
- Live: V12-B1 to V12-B5.

---

## 3. Close the popup on an in-app chat switch (D4 A)

The click records `getConversationId()`. While the popup is open, the session checks it every 500 ms, the poll the indexer already uses. **A switch is: the id is now a different, non-null value.** Null is never a switch: the Gemini app has no chat for a moment mid-switch, and a new chat page has no id. A brand-new ChatGPT chat keeps its `local-<uuid>~<load>` id until a reload.

**D4 A: on a switch the popup closes, whatever its state (fresh, kept, moved, mid-answer), and its call is cancelled.**

- Unit (`chatSwitch.test.ts`): "a different id is a switch", "null in between is not", "the same id after null is not", "a `local-` id that stays is not".
- Session: "a switch closes a kept and a moved popup and cancels the call".
- Live: V12-S1 to V12-S3.

---

## 4. Scrolling (D3 A, with the spec's "moved stays put")

**P3 establishes first:** which element scrolls on each site, whether the kept `Range` survives (re-render, claude.ai unmounting rows), and how each site scrolls by itself. A `scroll` listener on `document` in the capture phase hears every element's scroll.

**Behaviour, by popup state:**

| State | Highlight on screen | Highlight off screen |
|---|---|---|
| fresh (nothing typed, not moved) | follows, keeps its side, no lag (spec) | closes |
| kept (typed or asked, not moved) | follows | docks to the edge it went off, follows again when it returns |
| moved (dragged or moved by keyboard) | stays put | stays put |
| sheet (< 480 px) | stays docked | stays docked |

- Double-clicking the header puts a moved popup back next to its highlight, and it follows again (spec).
- Scrolls smaller than 2 px are ignored.
- A collapsed or disconnected range counts as off screen, never as a jump to (0, 0).
- Updates run at most once per frame.

**Sending a message in the chat (P3 (c), 2026-12-13):**
- **claude.ai and ChatGPT jump the page to the new message by themselves** (scrollTop 0 → 3438 and 0 → 10126). The kept range stays connected and valid during and after streaming, and nothing else auto-scrolls while the answer streams. The table already covers this: the highlight goes off screen, so a fresh popup closes and a kept one docks. Nothing new to build.
- **The Gemini app re-renders the old answer on send:** the kept range collapses (`collapsed: true`, rect 0 × 0, start in the old paragraph at offset 0) although the text is still on the page. Under the table alone that reads as "off screen": a fresh popup would close and a kept one would dock while its highlight is in plain view. So:
  - **At click time the session saves a text anchor:** the message id, the highlighted text as the message element's text nodes give it (not `toString()`, which adds MathML and line breaks), and its character offset in the concatenation of that element's text nodes.
  - **When the range is collapsed or disconnected,** the session re-finds the message by id (`adapter.getAllMessages()`, no new adapter method and no selector outside `src/sites/`), checks that the saved text sits at the saved offset, and builds a new `Range` there. If it is not there, it takes the text's one occurrence in the message. **No match, or more than one, means off screen** (never a guess at which one). The new range is kept, so this runs once per re-render, not per frame.
  - This drives only where the popup sits, never what is read or sent (decision 11 holds: a misfire costs a popup in the wrong place).
  - It is generic code: it applies on every site, though only the Gemini app has been seen to need it.
- **The Gemini app adds a second `infinite-scroller` on send;** the old one stays connected but stops scrolling. Nothing in v12 keeps a reference to a scroller: following listens for `scroll` on `document` in the capture phase, which hears whichever element scrolls. That is a rule for Task 10, with a test.

- Unit (`anchor.test.ts`, pure over a DOM fixture): "a re-rendered message gives a new range at the saved offset"; "the text moved, one occurrence: found"; "two occurrences and the offset is wrong: off screen"; "the message is gone: off screen"; "a formula in the message: the saved text comes from text nodes, so MathML does not break the match".
- Unit (`follow.test.ts`, `followAnchor(anchor, viewport, state) → FollowAction`): one test per table cell; "a collapsed or zero rect counts as off screen"; "a kept or moved popup is never closed by a scroll".
- Playwright (Task 10 step 1): scrolling inside the popup's thread does not reach `document`; a scroller added to the page after the popup opened is heard.
- Live: V12-F1 to V12-F9.

---

## 5. Friendly error messages (D6, D10, D11)

### What is wrong now

- `gemini.ts` throws `Gemini API request failed (<status>): <the whole body>`, and the popup shows it as is (a wrong key gives Google's raw JSON).
- **P4 (2026-12-13, `gemini-3.5-flash-lite`):** a wrong key is **400** `INVALID_ARGUMENT` with `details[].reason` `API_KEY_INVALID`; an empty key is **403** `PERMISSION_DENIED` with reason `ACCESS_DENIED`; a model that doesn't exist is **404** `NOT_FOUND` with "models/… is not found" and no `details`. v11's live check B13 saw a **401** for a real-looking wrong key. So one problem arrives under three statuses, and the classifier goes by status **and** reason, never status alone. The three bodies are saved verbatim in `fixtures/gemini-api-errors/` (the user checked them: no project number or account data).
- Only 429 is retried.
- `explain-error` carries only a string.
- Nothing can open the options page.
- A failed first explanation leaves nothing to do.

### Design

- **One pure classifier** (`src/llm/geminiErrors.ts`). It reads the status, Google's `error.status` and `error.details[].reason`, and the thrown error. Kinds: `no-key`, `bad-key`, `quota`, `bad-model`, `bad-request`, `server`, `blocked`, `offline`, `timeout`, `connection-lost`, `extension-updated`, `no-text`, `unknown`. A non-JSON body is `unknown` and is never shown.
- **The key rows (from P4), by status and reason:**

  | Response | Kind |
  |---|---|
  | 400 with reason `API_KEY_INVALID` | `bad-key` |
  | 401 (any body; B13) | `bad-key` |
  | 403 with reason `ACCESS_DENIED` | `bad-key` |
  | 400 with any other reason, or none | `bad-request` |
  | 403 with any other reason, or none | `unknown` (a permission problem we haven't seen; details in the console) |
  | 404 whose message names `models/` | `bad-model` |
  | 404 otherwise | `unknown` |

  - **`no-key` never comes from a response.** A key that is missing, empty or only spaces is caught before anything is sent, and the first-run card shows (section 8). So an empty key never reaches Google; the 403 row covers a key Google refuses for permission.
- **The kind travels, the details go to the console.** `explain-error` gains `kind` and `detail`. The background logs the detail, and the tab console logs it again with the `[gloss-ai]` prefix.
- **The banner (spec, picture 08):** Surface 2 grey, a warning icon, the sentence in bold, and at most one button in the Strong filled style. No colour. No Ask a follow-up button (spec).
- **Try again** appears after the first explanation fails. A new thread event `retry` (`unavailable → first`) makes one call. A failed follow-up puts its question back in the box; a failed Simplify keeps the old answer and is retried by pressing Simplify. **Changed in the Batch A fix round 2 (I1, 2026-12-15):** Try again also shows on the banner by the item (`above-answer`, `thread-end`), for every kind whose button is Try again (`cut-short` included), so all three places behave alike. By a failed Simplify it presses Simplify again at the same level (one call); by a failed follow-up it re-asks the same question (one call): the box is cleared if it still holds exactly that question, and a draft typed since is left alone. The banner goes first. The per-day quota and the kinds with no fixing action still show no button.
- **D10:** 500 and 503 are retried like 429, at most 2 times, then the error is `server`.
- **D11:** `<meta name="manifest.open_in_tab" content="true" />` in the options page.

### D6: the wording (my picks; the bad-key row is fixed by picture 08)

| Kind | Sentence | Button |
|---|---|---|
| `no-key` | the first-run card (section 8) | Open settings + Get a free key |
| `bad-key` | The Gemini API rejected the key. Paste a fresh key from Google AI Studio in settings. | Open settings |
| `quota` | Too many requests to the Gemini API. Try again in a minute; if it keeps happening, today's free quota may be used up. (When the body names the limit: "…the Gemini API's per-minute limit…" / "…today's free quota is used up.") | Try again |
| `bad-model` | The Gemini API doesn't know the model set in settings. Pick a current one. | Open settings |
| `bad-request` | The Gemini API couldn't handle this request. Details are in the console. | Try again |
| `server` | The Gemini API is having trouble right now. Try again in a moment. | Try again |
| `blocked` | The Gemini API declined to explain this passage (its safety filter). | none |
| `offline` | Couldn't reach the Gemini API. Check your internet connection. | Try again |
| `timeout` | The Gemini API took too long to answer. | Try again |
| `connection-lost` | Lost the connection to the extension. Reload this tab and try again. | none |
| `extension-updated` | Gloss-AI was updated. Reload this tab to keep using it. | none |
| `unknown` | Something went wrong calling the Gemini API. Details are in the console. | Try again |

Button labels follow the spec: "Open settings", "Try again", "Get a free key".

### Tests

- `geminiErrors.test.ts`: one test per row, reading the three P4 bodies from `fixtures/gemini-api-errors/` and Google's documented 429/5xx shapes; "400 `API_KEY_INVALID`, 401 and 403 `ACCESS_DENIED` are all `bad-key`"; "400 with another reason is `bad-request`"; "403 with another reason is `unknown`"; "the 404 model body is `bad-model`"; "a non-JSON body is unknown and never shown"; the quota scope is set only when the body names it.
- `explainSession.test.ts`: "a key that is only spaces shows the first-run card and sends nothing".
- `gemini.test.ts` (`fetch` stubbed): "retries 503 twice, then server"; "a TypeError while offline is offline"; "a safety stop is blocked".
- `errorCopy.test.ts`: every kind has its sentence and button; the naming guard covers them.
- `explainCall.test.ts`: timeout, lost connection and no text arrive as kinds; "whitespace-only is no text" (M4).
- `threadState.test.ts`: "retry from unavailable sends level 0 once".
- `popup.test.ts`: "the banner's sentence and button are text, never HTML"; "the error banner has no Ask a follow-up button".
- Live: V12-E1 to V12-E7.

---

## 6. Mixed formula selection (D12 A)

`highlightWithFormulas(range, formulaOf, formulaSource): string | null` in `formulaSelection.ts`:

- A formula is **wholly covered** when every one of its text nodes is selected in full.
- The output is the selected text in document order, with each wholly covered formula replaced once by its source as the reader writes it (`$…$`, or `$$…$$` for display math).
- A partly covered formula keeps its selected text raw.
- `style`/`script`/`noscript`/`template` text is skipped, and whitespace runs are collapsed to one space.
- With no whole formula it returns `null`, and the selection's own text is sent.
- Each adapter's `getFormulaHighlight` tries the single-formula rule first (unchanged), then this one.
- It uses only each site's existing, fixture-tested formula reader.

Tests, against `claude-math.html`, `gemini-app-math.html`, `gemini-app-formula.html` and `chatgpt-code-math-table.html`:
- "word + whole inline formula + word" (once per site);
- "two whole formulas";
- "a whole display formula → `$$…$$`";
- "a partly covered formula stays raw, whole ones are replaced";
- "no whole formula → null";
- "the result is found inside `getParagraphAround`'s text".

Live: V12-M1 to V12-M3.

---

## 7. Leftovers from the v10 review (D9)

| # | Issue | Where |
|---|---|---|
| M1 | Escape during IME composition closes the popup | Task 14 |
| M2 | A draft typed during a failed first explanation is lost | Task 7 (survives Try again) |
| M4 | A whitespace-only answer counts as an answer | Task 7 |
| M5 | `__glossLastPrompt()` can show a prompt whose send failed to connect | Task 1 |
| M8 | Keys on the popup's buttons reach the page | Task 14 |
| M9 | The show/hold sync in `index.ts` has no tests | Task 1 |

M3 and M6 are not in v12. M7 is item 3. **V12-T9** re-checks the "N earlier follow-ups left out" note live.

---

## 8. First run (D7 A + C), picture 09

With no key saved, the click checks the key before retrieval and shows a card centred in the body:
- the Gloss mark;
- **"To explain text, add a free Gemini API key."** in bold;
- "It takes about a minute, and the free tier costs nothing." in muted text;
- **Open settings** (filled Strong) and **Get a free key** (outlined; a link to Google AI Studio's API-key page, checked live before shipping).

The header has no Simplify. There is no Ask a follow-up button and no quote. Nothing is sent. Indexing goes on as usual (it is local).

- Session test: "no key → the first-run card; `prepare` is not called".
- Live: V12-K1, V12-K2.

---

## 9. Theme: grey-only light and dark (new work 1; spec "Theme and colours")

- **Tokens** (`src/content/ui/theme.ts`), exactly the spec's table:

  | Token | Light | Dark |
  |---|---|---|
  | `surface` | `#FFFFFF` | `#2B2C31` |
  | `surface2` | `#F4F5F7` | `#36373D` |
  | `border` | `#D5D8DD` | `#4C4E55` |
  | `controlBorder` | `#878C93` | `#808387` |
  | `text` | `#1B1C1E` | `#ECECEE` |
  | `muted` | `#5E6268` | `#A9ADB4` |
  | `strong` | `#1B1C1E` (words white) | `#ECECEE` (words `#1B1C1E`) |
  | `soft` | `#EAEBEE` | `#3C3D43` |

  They are written as CSS custom properties (`--gl-surface`, …) on the shadow root's popup and button, under a `data-theme="light|dark"` attribute.
- **Standing apart (spec c):** a 1 px Border outline in both modes, a shadow in light mode only, and the lighter surface in dark mode.
- **Two outline colours (conflict 17):** `border` (soft) for dividers and the popup's edge; `controlBorder` for the outline of anything you click or type in (outlined pills, the unfocused follow-up box). A focused control uses the Strong focus ring.
- **Choosing the mode (spec a + override):**
  - The setting `theme: 'auto' | 'light' | 'dark'` is new, on the options page (default `auto`).
  - Auto collects the `background-color` of every element from the highlighted text up to `<html>` (corrected after P5):
    - **each colour is parsed by the browser**: painted on a 1 × 1 canvas and read back as RGBA, so every CSS syntax works (`rgb()`, `hsl(none 0% 100% / 0.05)`, `oklch()`, `color()`, …);
    - layers with alpha 0 are skipped;
    - **translucent layers are composited** (source-over) onto the first opaque layer beneath them;
    - dark when the result's relative luminance is below 0.5.
  - Pure `pickTheme(layers: Rgba[], setting)`; the canvas parser is injected, so unit tests need no canvas.
  - If nothing opaque is found, the fallback is light (or the setting).
  - It is read again at every open, so the popup always matches the site's current theme.
  - The Explain button uses the same rule (spec: it "follows the site's theme like the popup").
- **No accent colour:** a test scans `src/content/ui/*.ts` and fails on any colour literal outside `theme.ts`. `color-mix(...)` is allowed when every colour in it is a `var(--gl-*)` (the Explain button's hover); a literal inside it is flagged like any other.
- **Contrast test (`theme.test.ts`), using the WCAG formula, in both modes:**
  - text, muted and strong-words pairs on their backgrounds (surface, surface2, soft) are ≥ 4.5:1;
  - the focus ring (Strong) on Surface is ≥ 3:1;
  - `controlBorder` ≥ 3:1 on both Surface and Surface 2 (the test fails below 3:1);
  - the soft Border's ratio is recorded, not required (it only draws dividers and the popup's edge).

Live: V12-T1 to V12-T5.

---

## 10. Drag, keyboard move, snap back and resize (new work 2; spec "Header and dragging")

- **Grab:**
  - the whole header, with a six-dot grip at its left as the hint;
  - text in the header can't be selected;
  - the cursor is an open hand, and a closed hand while dragging;
  - a drag starts after 4 px of movement, so a click (on Simplify, ×) is never a drag.
- **Bounds:** fully inside the window, 8 px from every edge, while dragging and after any window resize (pure `clampToViewport`).
- **After a drag:**
  - the popup is **moved**: it stays put, stops following, never closes on scroll;
  - it counts as kept for outside clicks and page Escapes (conflict 11);
  - it still closes on a chat switch (D4 A);
  - the quote line stays visible, so you still see what it explains.
- **Back:** double-clicking the header snaps it next to its highlight (D1 rules), and it follows again.
- **Keyboard (spec c):**
  - the grip is focusable ("Move" as its accessible name);
  - arrow keys move the popup 16 px when the grip has focus;
  - Enter or a double-click puts it back.
- **Resize (spec b):** a bottom-right corner handle, min 280 × 200 px, max the window minus margins. Remembered for every later popup in `local:popupSize` (its width the width, its height a maximum; only an axis dragged 4 px or more is saved), reset by a double-click on the handle or the options page's "Reset popup size" (conflict 12, changed by the user 2026-12-19).
- **Sheet (below 480 px):** no grip, no drag, no resize (spec a).
- **Next popup:** opens next to its own highlight as normal (spec a).

Tests:
- `drag.test.ts` (pure): "under 4 px is a click"; "clamped 8 px inside"; "a window resize pulls it back"; "arrow keys move 16 px"; "a sheet never drags".
- `popup.test.ts`: "a drag marks it moved"; "double-click restores following"; "resize min/max".
- `follow.test.ts`: the moved rows.
- Live: V12-D1 to V12-D15.

---

## 11. The follow-up box, hidden until asked (new work 3; spec "Follow-up box hidden until you ask for it")

| Popup state | Footer shows |
|---|---|
| loading, streaming | the context line only (no button, no box) |
| answer finished, nothing asked | the context line + **Ask a follow-up** (outlined pill, speech-bubble icon, right end of the row) |
| button clicked (or Enter/Space on it, or **/** while the popup has focus) | the rounded box (grows to 4 lines), focused, with a Strong outline and a Send arrow inside, faded until you type (conflict 4) |
| box open, empty, never sent: Esc or a click elsewhere in the popup | the box closes; the button comes back |
| box open with text: Esc or a click elsewhere | the box stays open, the text is kept |
| after a question was sent | the box stays open for the rest of this popup |
| error banner, first-run card | no button, no box |
| Simplify pressed | unchanged; Simplify never opens the box |

- The placeholder stays "Ask a follow-up question…" (spec a).
- `threadState.composerView` gains the mode `hidden | button | box`, driven by a new popup-local flag `boxOpened` that is set on open and never cleared after a send.

Tests:
- `threadState.test.ts` / `popup.test.ts`: one test per table row;
- "/ opens the box only when the popup has focus";
- "the arrow is faded while the box is empty";
- "Esc in an empty box closes the box, not the popup" (conflict 8);
- "a draft survives Esc".

Live: V12-U1 to V12-U8.

---

## 12. The look of every popup state (new work 4; spec pictures 02–11, "Body", "Footer", "Motion and accessibility")

- **Structure:**
  - header (grip · mark · "Explain" · level badge · Simplify · ×);
  - the quote line (Surface 2, one line, cut with …, conflict 7);
  - the body;
  - the footer (context line · Ask a follow-up / box).
- **Type and size (spec):**
  - system font, body 15 px at 1.55, inner padding 16 px;
  - buttons 28 px tall; × is an icon button with a tooltip;
  - Simplify is an outlined pill in `controlBorder` (conflict 1), Ask a follow-up and Get a free key too;
  - Send, Try again and Open settings are filled pills in Strong;
  - the hover look is a slight background tint.
- **States:**
  - **Loading (02):** 3 grey placeholder lines that shimmer, still under reduce-motion. The footer says "Reading the chat…".
  - **Streaming (03):** the text grows with a thin blinking caret at its end, which is removed on done.
  - **Finished (04):** the caret goes, and Ask a follow-up appears.
  - **After Simplify (05):** a small badge beside "Explain" shows the level ("simpler", "even simpler", "simplest"; a new `badge` field in `SIMPLICITY_LEVELS`, the existing level labels unchanged). At the simplest level Simplify is greyed.
  - **Thread (06):** your questions sit in Soft-grey bubbles on the right, answers plain on the left, 12 px apart.
  - **Info note (07):** a note replaces the context line's text (spec a: grey text, not a banner).
  - **Error (08), first run (09):** sections 5 and 8.
  - **Dragging (10):** section 10.
  - **Sheet (11):** section 1.
- **Context line (spec b):** a short line plus an ⓘ button that shows the full text today's note holds.
  - Pure `footerLine(report, coverage, thread)` → `{ short, full }`.
  - `short` is the first note if there is one (index catching up, order note, warming up, follow-ups left out), else "Whole chat · N messages indexed" or "N excerpts · M messages indexed".
  - `full` is today's complete text, unchanged.
- **Body details (spec):**
  - key terms bold as written;
  - code in monospace on a Surface 2 block;
  - a thin scrollbar that shows on hover, and a fade at the bottom edge when there is more;
  - if new text arrives while you have scrolled up, the view stays put and a "↓ New" pill appears, which scrolls down on click.
- **Motion (spec):**
  - opening is a fade plus a slight grow (150 ms), closing a fade (100 ms);
  - following has no lag;
  - with reduce-motion on there is no motion at all (shimmer still, caret steady).
- **Accessibility (spec):**
  - `role="dialog"`, named "Explanation";
  - the streamed answer sits in a polite live region;
  - a 2 px focus ring in Strong;
  - a fresh popup leaves focus on the page; once you click into it, focus moves into the popup and returns to the page on close;
  - every target is at least 24 × 24 px.

Tests:
- `popup.test.ts`: one test per state (classes and elements present: skeleton, caret, badge text, bubble side, banner, card); "the quote is text, never HTML"; "the ↓ New pill shows only when scrolled up".
- `footerLine.test.ts`.
- "reduce-motion removes the animations" (style check).
- "role and live region present".
- Live: V12-V1 to V12-V12, each in light and dark.

---

## 13. The Gloss mark (new work 5)

`src/content/ui/mark.ts` exports `glossMark(size: number): SVGElement`. It is built from the path data of `public/icon/gloss.svg` **without the tile `<rect>`**:
- the bubble outline;
- the highlight bar at 0.32 opacity;
- the highlighted line;
- the second line at 0.55 opacity.

It uses `fill`/`stroke="currentColor"` and is created with DOM calls, not `innerHTML`. It is used in the popup header (16 px), on the Explain button (16 px) and on the first-run card (32 px). It replaces the highlighter mark the mock-ups still draw (spec note).

- Tests: "the mark has no tile rect"; "every fill and stroke is currentColor or none"; "it takes the colour of its parent".
- Live: V12-L1 (all three places, light and dark, 100 % and 200 % zoom).

---

## 14. claude.ai answers with tool-use rows (new bug, found in Phase 0, 2026-12-13)

### What is wrong now

claude.ai answers that contain tool-use rows ("Settling where … should go", "Used a tool") are refused with "it has more than one text body, a layout I haven't seen yet". The v11 safety check worked as designed (`unreadableBecause` returns `'prose'` when an `AssistantMessage` holds more than one outer `[data-cds="Prose"]`), but this layout is now common. **The damage is wider than the popup message:** `roleFromRow` returns `null` for such a row, so the whole answer is never indexed, never sent as a nearby message for a highlight next to it, and leaves a hole in the chat's numbering checks.

### What the P6 capture shows (`claude-tool-use-2.html`; 2026-12-13)

- Each tool answer (web search, analysis tool) is `[data-testid="assistant-message"]` holding, in order: a hidden `h3[data-find-omitted]` "Claude responded: …" summary, a Prose (the lead-in, "I'll look up…"), one `[data-testid="TurnStatus"][data-cds="TurnStatus"]` row, a second Prose (the answer), then `[data-testid="message-actions"]`. **No text in the answer sits outside those.**
- The tool row holds a visible title row (`div[data-cds-row][role="group"]`) and a hidden live region (`span[role="status"][aria-live]`) repeating the same text. Both are inside `TurnStatus`, so one exclusion covers both.
- The analysis tool's row is closed (`data-closed`) and holds only its title; its code is not in the DOM. **The rule must not depend on `data-closed` or any other view state** (an opened row would otherwise add its code to the answer; the same reason as the Gemini app's code the model ran).
- **Not in your notes, found in the capture:** the web answer's source chips ("sciencedaily.com +3", a page title "+2", "science.nasa.gov") sit **inside the Prose**, at the end of a paragraph: `span[data-not-prose][data-citations] > … > a`. Today's reader would read them into the sentence (the ChatGPT citation-pill bug of v11, now on claude.ai). **Anchor on `[data-citations]`, not on `data-not-prose`:** `claude-conversation-2026-12.html` has `div[data-not-prose]` around its code blocks, which are answer content.
- **`claude-tool-use.html` (the rainbow chat, 2026-12-13), two turns:**
  - the rainbow answer: the "Claude responded" heading, a `TurnStatus` row "Settling where the rainbow explanation should go", a Prose, a second `TurnStatus` row "Used a tool", a second Prose, the action bar. **A tool row can come before the first Prose.** Both rows have the same shape as the web and analysis rows (title row plus hidden live region, `data-closed`, `data-state="done"`), so the one `TurnStatus` exclusion covers every kind seen so far;
  - the plain follow-up ("Now summarise that in five bullet points."): one Prose, no tool row.
  - No text outside the named parts in either answer.

### What is built (selectors only from the P6 capture; none are guessed)

- **Read every outer Prose of the answer, in document order**, each exactly as today, and join their blocks into one message. A Prose inside a tool row is not read.
- **Exclusions are named data entries** (selector, reason, fixture), the way `geminiAppBlocks.ts` does it:
  - `[data-testid="TurnStatus"]`: "a tool step, not the answer" (`claude-tool-use.html`, `claude-tool-use-2.html`). A status or thinking line such as "Settling where … should go" is left out for the same reason the Gemini app's thinking is: it is the model's working, not its answer.
  - `[data-citations]` inside a Prose: "a source link, not part of the answer's words" (`claude-tool-use-2.html`).
  - `h3[data-find-omitted]`: the hidden "Claude responded" summary, a screen-reader heading. It already sits outside every Prose, so it was never read; it is named so the accounting test accounts for it.
  - `[data-testid="message-actions"]`: the action bar (outside every Prose; named for the same reason).
- **Citations change single-Prose answers too.** An answer with source chips now reads without them. Its text changes, so its stored hash no longer matches and the indexer re-indexes it on its own; no `CHUNKER_VERSION` bump. `getMessageText` (the change key) and the blocks must leave the chips out together, so the key and the content can't disagree; a test pins that.
- **Accounting test:** every text node inside every answer of every claude.ai fixture is either inside a read Prose or inside a named exclusion (tool rows, the existing screen-reader heading). Text that is neither fails the test, so a new kind of row shows up as a failure, not as index pollution.
- **At runtime, text outside both** logs a structure-only warning (tag and attribute names, never text). It only drives that note: the Proses are still read (decision 11).
- **A highlight inside a tool row** gets a reason instead of an explanation: "This is one of Claude's tool steps, not part of its answer, so I don't explain it." **A highlight that is only a source chip** gets: "This is a source link, not part of Claude's answer, so I don't explain it." A selection that covers answer words and a chip is explained, with the chip's text dropped from the highlight.
- **A selection across two bodies:** the paragraph comes from the body where the selection starts.
- **No `CHUNKER_VERSION` bump.** A single-Prose answer without source chips reads byte for byte as before: the golden test, `claudeNewLayout.test.ts` and `claudeMath.test.ts` stay unchanged. Answers that were refused before had no index rows, so they are indexed fresh.

### Tests

- `claudeToolUse.test.ts` (P6 fixtures):
  - "an answer with tool rows reads every body in order, no tool-row text" (both fixtures, including the rainbow answer whose first row comes before any Prose);
  - "the accounting test covers every text node";
  - "a highlight in a tool row gets the reason";
  - "the answer is recognised (role assistant, id from data-index), so it is indexed and can be a nearby message";
  - "a following answer's nearby messages include it";
  - "text outside bodies and exclusions logs a warning and is not read";
  - "source chips are not read; the sentence before them is whole" and "`getMessageText` leaves them out too";
  - "an opened tool row (`data-closed` removed, code added inside it) changes nothing that is read";
  - "a highlight that is only a source chip gets the reason; a selection with words and a chip sends the words";
  - "`div[data-not-prose]` around a code block is still read" (`claude-conversation-2026-12.html`).
- The golden test and the existing claude.ai tests unchanged.
- Live: V12-C1 to V12-C10, plus B1/B2 on claude.ai.

---

## Optional extras (still NOT in scope)

Keeping the popup inside the chat column, off the site's top bar and composer (seen in P1's narrow run on the Gemini app; it would need each site's column element from a fixture, and it competes with the room a narrow window has); stop button while streaming (spec "c can come later"); A− / A+ text size in settings (spec "b can come later"); copy button; a keyboard shortcut or right-click menu for Explain; Chrome side-panel mode; options page in dark mode; remembering the popup's size or spot.

---

## Phase 0: live probes (you; text-free; about 25 minutes)

Paste each helper into the DevTools console of the chat tab (the **"Gloss-AI"** context or "top" both work: the popup's shadow root is open). They print tag names, attribute names, site UI labels and numbers, never chat or selected text. Use throwaway chats for anything saved. P1–P4 are unchanged from the first draft; P5 is new, for the theme.

### P1: why the popup overflows (item 1)

Open a popup where it runs off screen (and, separately, in the ~560 px window), then run:

```js
// Gloss v12 popup probe: numbers only.
(() => {
  const popup = document.querySelector('highlight-explainer-popup')?.shadowRoot?.querySelector('.popup');
  if (!popup) return console.warn('open a popup first');
  const r = popup.getBoundingClientRect();
  const cw = document.documentElement.clientWidth, ch = document.documentElement.clientHeight;
  const h = (s) => Math.round(popup.querySelector(s)?.getBoundingClientRect().height ?? -1);
  console.table({
    window: { w: innerWidth, h: innerHeight, scrollbarW: innerWidth - cw, scrollbarH: innerHeight - ch, zoom: devicePixelRatio, pinch: visualViewport?.scale },
    popup: { left: Math.round(r.left), top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
    overflow: { left: Math.max(0, -r.left), top: Math.max(0, -r.top), right: Math.max(0, Math.round(r.right - cw)), bottom: Math.max(0, Math.round(r.bottom - ch)) },
    parts: { header: h('.popup-header'), thread: h('.popup-thread'), footer: h('.popup-footer'), clipped: popup.scrollHeight - popup.clientHeight, maxHeight: popup.style.maxHeight },
  });
})();
```

Also note in words: where the highlight was, which edge overflowed, whether the window was resized or zoomed after opening, whether a thread had grown.

### P2: each site's selection chip (item 2)

```js
// Gloss v12 chip probe. Run it, go back to the page, select text in an answer within the delay, wait for
// the site's chip, keep still. Prints what appeared near the selection after mouseup, and where.
window.__glossChipProbe = (delaySec = 6) => {
  const changed = new Map();
  let up = performance.now();
  const onUp = () => { up = performance.now(); changed.clear(); };
  document.addEventListener('mouseup', onUp, true);
  const mo = new MutationObserver((recs) => {
    const t = Math.round(performance.now() - up);
    for (const r of recs) {
      if (r.type === 'attributes') changed.set(r.target, t);
      for (const n of r.addedNodes) if (n instanceof Element) changed.set(n, t);
    }
  });
  mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'hidden', 'data-state', 'aria-hidden'] });
  console.log(`select text now; reading in ${delaySec} s`);
  setTimeout(() => {
    mo.disconnect();
    document.removeEventListener('mouseup', onUp, true);
    const sel = getSelection();
    if (!sel || sel.isCollapsed) return console.warn('no selection when the probe read the page');
    const range = sel.getRangeAt(0);
    const s = range.getBoundingClientRect();
    const lines = [...range.getClientRects()];
    const end = lines[lines.length - 1] ?? s;
    const appearedAt = (el) => { for (let e = el; e; e = e.parentElement) if (changed.has(e)) return { root: e, t: changed.get(e) }; return null; };
    const found = new Map();
    for (let y = s.top - 160; y <= s.bottom + 160; y += 6)
      for (let x = s.left - 160; x <= s.right + 160; x += 6)
        for (const el of document.elementsFromPoint(x, y)) {
          if (el.closest('highlight-explainer-button, highlight-explainer-popup') || range.intersectsNode(el)) continue;
          const a = appearedAt(el);
          if (a && !found.has(a.root)) found.set(a.root, a.t);
        }
    window.__glossChips = [...found.keys()];
    console.table(window.__glossChips.map((el, i) => {
      const r = el.getBoundingClientRect();
      const label = (e) => ['aria-label', 'data-testid', 'title'].map((k) => e.getAttribute(k)).filter(Boolean).join(' | ');
      return {
        i, el: `${el.tagName.toLowerCase()}[${el.getAttributeNames().join(',')}]`,
        labels: [el, ...el.querySelectorAll('[aria-label],[data-testid],[title]')].map(label).filter(Boolean).join(' / '),
        position: getComputedStyle(el).position, appearedMsAfterMouseup: found.get(el),
        fromSelLeft: Math.round(r.left - s.left), fromSelTop: Math.round(r.top - s.top), fromSelBottom: Math.round(r.top - s.bottom),
        fromEndRight: Math.round(r.left - end.right), w: Math.round(r.width), h: Math.round(r.height),
        selLines: lines.length,
      };
    }));
  }, delaySec * 1000);
};
// Save candidate i (from the table) as a fixture, byte for byte, without <script>/<style>.
window.__glossChipSave = (i, name) => {
  const el = window.__glossChips?.[i];
  if (!el) return console.warn('run __glossChipProbe first');
  const clone = el.cloneNode(true);
  clone.querySelectorAll('script, style').forEach((n) => n.remove());
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([`<!-- gloss chip fixture, ${new Date().toISOString()} -->\n${clone.outerHTML}`], { type: 'text/html' }));
  a.download = `${name}.html`;
  a.click();
};
```

Per site, in a throwaway chat:
- a one-word, a one-line and a three-line selection;
- one near the top of the window and one near the bottom;
- in a normal and a ~560 px window;
- **in the site's light and dark theme.**

Paste me the tables. Save one chip per site: `__glossChipSave(i, 'claude-chip')`, `'chatgpt-chip'`, `'gemini-app-chip'`, into `fixtures/`, untracked. Also say whether the chip sits inside the conversation area or at the end of `<body>`.

### P3: scrolling and the kept range (item 4)

```js
// Gloss v12 scroll probe: which elements scroll, and does a kept range survive.
window.__glossScrollProbe = (sec = 8) => {
  const hits = new Map();
  const on = (e) => { const t = e.target; const k = t === document ? 'document' : `${t.tagName.toLowerCase()}[${t.getAttributeNames().join(',')}]`; hits.set(k, (hits.get(k) ?? 0) + 1); };
  document.addEventListener('scroll', on, { capture: true, passive: true });
  console.log(`scroll the chat now (${sec} s)`);
  setTimeout(() => { document.removeEventListener('scroll', on, true); console.table([...hits].map(([el, n]) => ({ el, n }))); }, sec * 1000);
};
window.__glossKeepRange = () => { const s = getSelection(); window.__glossKept = s && !s.isCollapsed ? s.getRangeAt(0).cloneRange() : null; console.log(window.__glossKept ? 'kept' : 'select text first'); };
window.__glossCheckRange = () => {
  const r = window.__glossKept; if (!r) return console.warn('nothing kept');
  const b = r.getBoundingClientRect();
  console.log({ startConnected: r.startContainer.isConnected, endConnected: r.endContainer.isConnected, collapsed: r.collapsed, rect: [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)] });
};
```

Per site:
- `__glossScrollProbe()` while scrolling the chat;
- `__glossKeepRange()` on a selection, then `__glossCheckRange()` after:
  - (a) a small scroll;
  - (b) scrolling far away and back (claude.ai: a long chat);
  - (c) sending a message so an answer streams below;
  - (d) on claude.ai, noting whether the page scrolls by itself while streaming.

### P4: what the Gemini API returns for a bad key and a bad model (item 5)

In the **service worker** console (chrome://extensions → Gloss-AI → "service worker"). The first call uses a **fake** key; the third reads your saved key and never prints it.

```js
const url = (m) => `https://generativelanguage.googleapis.com/v1beta/models/${m}:streamGenerateContent?alt=sse`;
const body = JSON.stringify({ contents: [{ parts: [{ text: 'hi' }] }] });
const { apiKey } = await chrome.storage.local.get('apiKey');
for (const [label, key, model] of [['fake key', 'AIzaFAKE0000000000000000000000000000000', 'gemini-3.5-flash-lite'], ['empty key', '', 'gemini-3.5-flash-lite'], ['bad model', apiKey, 'gemini-0-not-a-model']]) {
  const r = await fetch(url(model), { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body });
  console.log(label, r.status, await r.text());
}
```

Before pasting, blank any project number or anything account-shaped; the bodies become test data.

### P5 (new): the page background each site shows (item 9, theme detection)

Select text in an answer, then run this. It prints colours and tag/attribute names only.

```js
// Gloss v12 theme probe: the backgrounds from the selection up to <html>, and what Auto would pick.
(() => {
  const sel = getSelection();
  if (!sel || sel.isCollapsed) return console.warn('select text in an answer first');
  const rows = [];
  for (let el = sel.anchorNode.parentElement; el; el = el.parentElement) {
    const bg = getComputedStyle(el).backgroundColor;
    rows.push({ el: `${el.tagName.toLowerCase()}[${el.getAttributeNames().join(',')}]`, bg });
  }
  const first = rows.find((r) => !/rgba\(.*,\s*0\)$|transparent/.test(r.bg));
  console.table(rows);
  console.log('first opaque background:', first?.bg ?? 'none (falls back to the setting / light)');
})();
```

Run it on each site **in its light theme and in its dark theme** (each site's own theme switch), in an answer and in one of your own messages. Tell me if "first opaque background" ever looks wrong for the theme you are in.

### P6 (new, 2026-12-13): a claude.ai answer with tool-use rows (section 14)

1. Open a **throwaway** claude.ai chat. Ask for things that make Claude use tools, one per message, for example:
   - "Search the web for today's top science headline and summarise it in two paragraphs."
   - "Use the analysis tool to compute the first 15 prime numbers, then explain how you checked them."
   - If you see a "Settling where … should go"-style status row in some other kind of answer, reproduce that kind too.
2. Let every answer finish.
3. Paste this helper once into the claude.ai tab's console:

```js
// Gloss v12 fixture saver (claude.ai). Saves ONE element as an HTML file, minus <script>/<style>.
window.__glossSave = (name, el) => {
  if (!(el instanceof Element)) return console.warn('pass an element, e.g. __glossSave("tool-use", $0)');
  const clone = el.cloneNode(true);
  clone.querySelectorAll('script, style').forEach((n) => n.remove());
  const path = location.pathname.replace(/[^/]+$/, '<id>');
  const html = `<!-- gloss fixture, captured ${new Date().toISOString()}, path ${path} -->\n${clone.outerHTML}`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  a.download = `claude-${name}.html`;
  a.click();
  console.log('saved claude-' + name + '.html,', html.length, 'characters');
};
```

4. Right-click the first message → Inspect. In Elements, click upward until the blue highlight covers **the whole conversation and nothing else** (no sidebar, no top bar), then one level higher.
5. Run `__glossSave('tool-use', $0)`. Move the file into `fixtures/` with the file manager, not VS Code. If you made a second kind of tool chat, save it as `'tool-use-2'`.
6. Optional: start another tool answer and save while it is still running (`'tool-use-streaming'`).
7. Tell me which rows are tool rows, in words.

**Stop after Phase 0.** I write the results into this plan, finalise D5 from P2 and the theme rule from P5, and commit the plan (with your approval) before Task 1.

## Phase 0 results (2026-12-13)

Run by the user in Chrome, window 1102 × 631–687 CSS px, zoom 1.25, all sites in their dark theme unless noted.

**P1 (overflow): not reproduced.**
- ChatGPT, a line near the bottom (selection top 488): popup at left 434, top 71, 460 × 412; header 44, thread 248, footer 119; `maxHeight` 474.4 px; overflow 0 on every edge.
- The Gemini app, a line near the bottom (selection top 473): left 385, top 8, 460 × 459; thread 295 (scrolls), footer 119; `maxHeight` 458.8; overflow 0.
- claude.ai: only the "more than one text body" refusal popup could open (section 14): 109 px tall, above the selection, overflow 0.
- **What this means for T3:** the original overflow remains unexplained. The header (44) + footer (119) = 163 px is large, so candidate cause 1 (a short popup clipping its footer) stays the most likely. Section 1's fixes are kept as planned: a measured minimum height, client size, click-time anchor, re-placing on resize and zoom. The hidden follow-up box (section 11) also shrinks the footer.
- **Narrow window (2026-12-13), the Gemini app, 635 × 618 CSS px, zoom 1.25, dark:**
  - a middle line (selection top about 250): below the selection, left 24, top 277, 460 × 333; header 44, thread 170, footer 119; `maxHeight` 333.3 px; overflow 0. Cramped: the thread shows about 5 lines.
  - a bottom line (selection top about 480): above, left 24, top 8, 460 × 467; thread 303; `maxHeight` 467.1; overflow 0.
  - The popup covers the top bar and most of the composer at this width. Not an overflow; it supports the hidden follow-up box and the named thread minimum (section 1, V12-P8). Keeping the popup inside the chat column is an optional extra, out of scope (your decision, 2026-12-13).
- **Narrow window, ChatGPT (2026-12-13), 635 × 618, dark:**
  - a middle line (selection top about 277): below, left 26, top 303, 460 × 307; header 44, thread 144, footer 119; `maxHeight` 307.4 px; overflow 0. Only about 4 lines of thread visible.
  - a bottom line (selection top about 422): above, left 26, top 87, 460 × 328; thread 164 (the content was shorter than the room); `maxHeight` 407.0; overflow 0.

**P2 (chips): see section 2's table.** Fixtures saved. The Gemini app's was trimmed on 2026-12-13 to the `highlight-to-ask-menu` element; the cdk overlay container around it was dropped. All three were scanned: no email, name, avatar URL or key. The only "token-like" strings are two Angular class names. Visible text is only the chips' own labels. They stay untracked until you have looked at them once (Task 12 step 1).

**P3 (scrolling):**
- The elements that scroll: claude.ai `div[data-autoscroll-container][data-claude-chat-column]`; ChatGPT `div[data-mcp-app-scroll-host][data-thread-reading]`; the Gemini app `infinite-scroller[data-test-id]`. All of them were heard by a capture-phase `scroll` listener on `document`, which confirms the design in section 4.
- **The kept range stayed connected** after a small scroll and after scrolling about 2,000–2,700 px away and back, on all three sites, and its rect follows the text. So following the highlight from its `Range` is sound at these distances. A collapsed range is still handled as off screen.
- **New finding:** our Explain button stays at a fixed screen spot while the page scrolls and ends up over unrelated text. The sites' chips follow (ChatGPT, the Gemini app) or hide (claude.ai). This is decision **D13**.
- **(c), sending a message (2026-12-13), a word near the top of the first answer, range kept:**
  - claude.ai: the page jumps to the new message by itself (scrollTop 0 → 3438). The range stays connected and valid (rect top −3108) during and after streaming. No other auto-scroll during streaming.
  - ChatGPT: the same jump (0 → 10126); the range stays valid throughout.
  - **The Gemini app: the range collapses on send** (rect 0 × 0; start container the old `p[data-path-to-node]`, offset 0): the old answer's text nodes are re-rendered. **A second `infinite-scroller` appears;** the old one stays connected but stops scrolling (scrollTop 0, height 1088; the new one at 3785 of 4526).
  - Built into section 4 and Task 10: re-anchoring by message id and text offset after a collapse, and no kept scroller reference.

**P4 (2026-12-13), the service-worker console, `gemini-3.5-flash-lite`; the bodies hold no project number or account data (checked by the user):**
- a fake key: 400 `INVALID_ARGUMENT`, `details[0].reason` `API_KEY_INVALID`, "API key not valid. Please pass a valid API key."
- an empty key: 403 `PERMISSION_DENIED`, reason `ACCESS_DENIED`, "Permission denied on the service."
- a bad model (`gemini-0-not-a-model`, real key): 404 `NOT_FOUND`, "models/gemini-0-not-a-model is not found for API version v1beta, …", no `details`.
- Saved verbatim as `fixtures/gemini-api-errors/400-api-key-invalid.json`, `403-empty-key-access-denied.json`, `404-bad-model.json`. With B13's 401, the classifier maps by status and reason (section 5).

**P5 (backgrounds):**
- ChatGPT: dark, answer `main` rgb(0,0,0); own message bubble rgb(23,62,118). Light: `main` rgb(252,252,252); bubble rgb(232,243,254).
- the Gemini app: dark, answer body rgb(15,15,15); own message span rgb(23,23,23). Light: body rgb(250,249,249); span rgb(242,240,240).
- claude.ai: dark, answer `div[data-autoscroll-container]` rgb(25,25,25). Own message: `div[class,style]` with `hsl(none 0% 100% / 0.05)`, a 5 % white overlay. **The first-draft rule picked that and read LIGHT on a dark page: wrong.** Fixed in section 9 (browser parsing plus compositing), and the case is a test.
- **claude.ai light (2026-12-13):** answer `div[data-autoscroll-container]` rgb(255,255,255). Own message: `div[class,style]` with `hsl(none 0% 4.31373% / 0.05)`, a 5 % near-black overlay over white; composited, it must read **light** (a unit test beside the dark case, section 9). claude.ai's chip in light theme is the same as in dark (`div[data-selection-tooltip]`, fixed, about 44 px above the selection).

**New bug: claude.ai tool-use rows.** Section 14, Task 0b, capture P6.

**P6 (tool-use capture), 2026-12-13:** `claude-tool-use-2.html` (web search and analysis tool, 2 answers) is in `fixtures/`, scanned and read (section 14). **The analysis-tool answer is refused live too, so every tool kind is affected.** Found in the capture: source chips inside the Prose (a second bug, same task). `claude-tool-use.html` (the rainbow chat, two turns) followed the same day, scanned and read (section 14).


**Phase 0 is complete (2026-12-13).** Nothing is missing; implementation starts with Task 0b.

---

## Review Focus

The five failure modes most likely to bite, which the items imply but obvious tests miss:

1. **A scroll the user didn't cause** (a site's auto-scroll while streaming, its jump after sending; on the Gemini app also a re-render that collapses the range) closes or throws the popup around. Expected: a fresh popup follows; kept and moved popups never close on a scroll. Pinned by `follow.test.ts` "a kept or moved popup is never closed by a scroll" (Task 10), and live V12-F4.
2. **A drag that starts on a header button.** Pressing Simplify or × and moving the mouse slightly would drag the popup or swallow the click. Expected: under 4 px is a click, and a press on a button never starts a drag. Pinned by `drag.test.ts` "under 4 px is a click" and `popup.test.ts` "a press on Simplify or × never starts a drag" (Task 9).
3. **The theme read from the wrong layer.** A transparent page, or a site whose background sits on a fixed layer outside the selection's ancestors, makes Auto pick light on a dark page. **Seen in P5:** claude.ai's own-message 5 % white overlay. Expected: translucent layers are composited over the opaque one beneath; when nothing opaque is found, the popup uses the setting, else light; a wrong guess only changes the look. Pinned by `theme.test.ts` "a 5 % white overlay on rgb(25,25,25) is dark" and "all transparent → the fallback" (Task 2), the canvas-parser browser check (Task 2 step 2), and live V12-T2.
4. **An Escape or a click-away that loses a draft** under the new box rules. Expected: text in the box is never discarded by Escape or by a click elsewhere in the popup. Pinned by `popup.test.ts` "a draft survives Esc and a click elsewhere" (Task 6).
5. **A very small window** (360 × 400), or one resized while a moved popup sits near its edge. Expected: the whole popup stays on screen, footer included. Pinned by `placement.test.ts` "a 360 × 400 window keeps the whole popup on screen" (Task 8) and `drag.test.ts` "a window resize pulls it back" (Task 9).

---

## File Structure

| File | Change | Responsibility |
|---|---|---|
| `src/content/explainSession.ts` (+ test) | create | One click's popup session: prepare, send, Simplify, follow-ups, retry, first run, switch, follow, drag state. Popup, port, settings, prepare and clock injected. |
| `src/content/index.ts` | modify | Reads the selection and the page, starts a session. |
| `src/content/ui/theme.ts` (+ test) | create | Tokens, `pickTheme` (compositing), `themeCss`, the contrast formula. Pure. |
| `src/content/ui/cssColor.ts` | create | `parseCssColor` via a 1 × 1 canvas (browser parsing of every CSS colour syntax). |
| `src/sites/claude.ts`, `src/sites/claudeExclusions.ts` (+ `claudeToolUse.test.ts`) | modify / create | Multi-body answers with tool rows (section 14). |
| `fixtures/claude-tool-use*.html` | create | P6 captures. |
| `fixtures/gemini-api-errors/*.json` | create | P4: the Gemini API's bodies for a wrong key, an empty key and a bad model. |
| `src/content/ui/mark.ts` (+ test) | create | `glossMark(size)`. |
| `src/content/ui/popup.ts` (+ test) | modify | Structure, states, banner, card, box modes, drag/resize handles, a11y, motion. |
| `src/content/ui/popupStyle.ts` | create | The popup's CSS, using only `var(--gl-*)`. |
| `src/content/ui/footerLine.ts` (+ test) | create | `footerLine` → `{ short, full }`. Pure. |
| `src/content/ui/drag.ts` (+ test) | create | Drag threshold, `clampToViewport`, keyboard move, resize limits. Pure. |
| `src/content/ui/placement.ts` (+ test) | modify | D1 C, D2 A/B, spec sizes, measured chrome, client size. |
| `src/content/ui/follow.ts` (+ test) | create | `followAnchor`, pure. |
| `src/content/ui/anchor.ts` (+ test) | create | `saveTextAnchor`, `reanchor`: find the highlight again after a re-render. |
| `src/content/chatSwitch.ts` (+ test) | create | `isChatSwitch`, pure. |
| `src/content/ui/buttonPlacement.ts` (+ test) | create | `placeExplainButton`, pure. |
| `src/content/ui/explainButton.ts` (+ test) | modify | New look, theme, mark, chips. |
| `src/content/threadState.ts` (+ test) | modify | `retry`; composer mode `hidden / button / box`. |
| `src/content/explainCall.ts` (+ test) | modify | Failures as kinds; whitespace-only = no text. |
| `src/content/errorCopy.ts` (+ test) | create | Kind → sentence + button. |
| `src/context/levels.ts` | modify | `badge` field per level (labels unchanged). |
| `src/llm/geminiErrors.ts` (+ test), `src/llm/gemini.ts` (+ new test) | create / modify | Classifier; typed errors; 5xx retries. |
| `src/messaging/types.ts`, `src/background/handleExplain.ts`, `src/entrypoints/background.ts` | modify | `kind` + `detail`; open the options page. |
| `src/options/storage.ts`, `src/entrypoints/options/index.html`, `main.ts` | modify | `theme` setting (`local:theme`); `open_in_tab`. |
| `src/sites/types.ts`, `claude.ts`, `chatgpt.ts`, `geminiApp.ts` (+ tests) | modify | `getSelectionChipRects?()`; `getFormulaHighlight` uses the mixed rule. |
| `src/sites/formulaSelection.ts` (+ test) | modify | `highlightWithFormulas`. |
| `fixtures/*-chip.html`, `src/llm/__fixtures__/*.json` | create | P2 captures, P4 bodies (scrubbed). |

---

## Tasks

Execution: **a fresh implementer and a fresh reviewer per task** (superpowers:subagent-driven-development). Each task: failing tests first, then code, then `npm test` (PowerShell, **including the unchanged golden test**), `npm run compile`, `npm run build`, then one commit; the reviewer checks the task against this plan and the spec pictures it names before the next task starts.

| # | Task | Items | Depends on |
|---|---|---|---|
| 0 | Phase 0 probes P1–P6, plan finalised | all | — |
| 0b | **claude.ai tool-use rows (bug)** | 14 | P6 |
| 1 | Session module | D8, M5, M9 | 0 |
| 2 | Theme tokens, detection, setting, contrast tests | 9 | 1 |
| 3 | Gloss mark; Explain button restyle | 13, 2 (look) | 2 |
| 4 | Popup structure and every state's look | 12 | 2, 3 |
| 5 | Motion, scrolling details, accessibility | 12 | 4 |
| 6 | Follow-up box hidden until asked | 11 | 4 |
| 7 | Error kinds, banners, first-run card, open settings | 5, 8, M2, M4 | 4, 6 |
| 8 | Placement | 1 | 4 |
| 9 | Drag, keyboard move, snap back, resize | 10 | 8 |
| 10 | Follow on scroll | 4 | 8, 9 |
| 11 | Close on chat switch | 3 | 1 |
| 12 | Explain button vs chips; button on scroll | 2, D13 | 3, P2, D13 |
| 13 | Mixed formula selection | 6 | — |
| 14 | v10 leftovers M1, M8 (with the new Escape rules) | 7 | 6 |
| 15 | Independent whole-branch review | — | 1–14 |
| 16 | Live checklist (you) and docs | — | 15 |

### Task 0: Phase 0 (you) and finalising the plan

- [ ] P1–P5 run; results pasted.
- [ ] I write "Phase 0 results" here, finalise D5 (P2) and the theme rule (P5), and confirm the conflicts list with you. **Stop for your OK, then commit the plan.**

### Task 0b: claude.ai answers with tool-use rows (section 14)

Built first: it is a bug that blocks explanations on a common layout today (CLAUDE.md workflow rule 5: a reported bug is fixed within the current version).

**Files:** modify `src/sites/claude.ts`; create `src/sites/claudeExclusions.ts`, `src/sites/claudeToolUse.test.ts`; add `fixtures/claude-tool-use*.html` (after the scan).

**Interfaces:**
- Produces: `CLAUDE_EXCLUSIONS: readonly { name: string; selector: string; reason: string; fixture: string }[]` and `bodiesOf(answer: Element): Element[]` (the outer Proses not inside an exclusion, in document order).
- `SiteAdapter` does not change.

- [ ] **Step 1:** Scan the P6 fixtures (email, name, avatar URLs, token-shaped strings); you look once; then they are tracked. Read the tool rows' structure and write the exclusion entries from it. **No selector is written from the description alone.**
  - `claude-tool-use-2.html`: **scanned 2026-12-13, clean** (no email, name, image or avatar; the only ids are four message `data-turn-key` uuids, as in the tracked `claude-conversation-2026-12.html`; the three URLs are the public news sources it cited). Structure read: section 14, "What the P6 capture shows".
  - `claude-tool-use.html`: **scanned 2026-12-13, clean** (no email, name, URL, image or avatar; the only ids are four message uuids). Structure read: section 14. Add a test: "the plain answer after a tool answer reads byte for byte as a single-Prose answer".
- [ ] **Step 2: Failing tests:** section 14's list.
- [ ] **Step 3:** Implement: `unreadableBecause` no longer returns `'prose'` for several bodies; the content, blocks, paragraph and streaming paths read `bodiesOf`; a highlight in an exclusion gets the reason; text outside both is a structure-only warning.
- [ ] **Step 4:** Suite (golden and the existing claude.ai tests unchanged), compile, build. Live B1/B2 on claude.ai and V12-C1 to V12-C10. Commit.

### Task 1: The session module (D8, M5, M9)

**Files:** create `src/content/explainSession.ts` (+ test); modify `src/content/index.ts`.

**Interfaces:**
- Produces: `startExplainSession(deps: SessionDeps, input: { raw: RawFocal; range: Range; selectionText: string; conversationId: string | null }): ExplainSession`, where:
  - `SessionDeps = { popup: PopupHandle; connect: () => CallPort; getSettings: () => Promise<Settings>; prepare: (conversationId: string | null, focal: FocalInput, settings: Settings) => Promise<PreparedExplain>; record: (p: PreparedExplain, label: string | null) => void; now: () => number }`;
  - `ExplainSession = { close(): void }`.
- Later tasks add to it.

- [ ] **Step 1: Failing tests** (a fake popup records its calls; a fake port):
  - `a level-0 failure shows the error and leaves Simplify hidden`
  - `a failed follow-up puts its question back and removes the turn`
  - `a failed Simplify restores the old answer`
  - `markDone runs before the thread advances`
  - `closing mid-prepare sends nothing`
  - `the prompt is recorded only after the call connected` (M5)
- [ ] **Step 2:** Move the body of `handleExplainClick` after `readRawFocal` into the session. Behaviour is unchanged, except M5.
- [ ] **Step 3:** Full suite (golden unchanged), compile, build. Live smoke: one Explain, one Simplify, one follow-up on claude.ai. Commit.

### Task 2: Theme (new work 1)

**Interfaces:**
- Produces:
  - `type ThemeName = 'light' | 'dark'`;
  - `type ThemeSetting = 'auto' | 'light' | 'dark'`;
  - `TOKENS: Record<ThemeName, Record<'surface' | 'surface2' | 'border' | 'controlBorder' | 'text' | 'muted' | 'strong' | 'strongText' | 'soft', string>>` (the spec's values; `strongText` is `#FFFFFF` / `#1B1C1E`);
  - `type Rgba = { r: number; g: number; b: number; a: number }` (0–255, `a` 0–1);
  - `parseCssColor(css: string): Rgba | null` (in `cssColor.ts`, canvas-based);
  - `pickTheme(layers: Rgba[], setting: ThemeSetting): ThemeName` (layers from the highlight upward; translucent ones composited onto the first opaque one beneath);
  - `themeCss(): string` (both modes, as `[data-theme=…]` blocks of `--gl-*`);
  - `contrastRatio(a: string, b: string): number`;
  - `Settings.theme: ThemeSetting` (`local:theme`, fallback `'auto'`).

- [ ] **Step 1: Failing tests:**
  - `TOKENS match the spec table`
  - `every text pair ≥ 4.5:1 in both modes`
  - `focus ring ≥ 3:1`
  - `controlBorder ≥ 3:1 on Surface and Surface 2 in both modes` (fails below 3:1)
  - `outlined pills and the unfocused box use controlBorder; dividers and the popup edge use border`
  - `soft border ratio recorded`
  - `pickTheme: first opaque dark → dark`
  - `alpha-0 layers skipped`
  - `a 5 % white overlay on rgb(25,25,25) is dark (claude.ai, P5)`
  - `a 5 % near-black overlay (hsl(none 0% 4.31373% / 0.05)) on rgb(255,255,255) is light (claude.ai light, P5)`
  - `P5's colours: ChatGPT bubble rgb(23,62,118) dark, rgb(232,243,254) light; Gemini app span rgb(23,23,23) dark, rgb(242,240,240) light`
  - `a 90 % white layer over black is light (compositing, not skipping)`
  - `all transparent → light, or the setting`
  - `setting light/dark wins over the page`
  - `no colour literal in src/content/ui outside theme.ts`
  - `options page saves and loads theme`
- [ ] **Step 2:** Implement; the options page gets a "Popup theme: Auto (match the site) / Light / Dark" select. Browser check (Playwright, real Chrome): `parseCssColor` on `hsl(none 0% 100% / 0.05)`, `rgb(25 25 25)`, `oklch(0.2 0 0)`, `color(srgb 0.1 0.1 0.1)` and `transparent` returns the expected RGBA (±2 per channel).
- [ ] **Step 3:** Suite, compile, build. Commit.

### Task 3: The Gloss mark and the Explain button's look (new work 5; item 2's look)

**Interfaces:**
- Consumes: `TOKENS`, `pickTheme` (Task 2).
- Produces: `glossMark(size: number): SVGElement`; `ExplainButtonHandle.show(rect: DOMRect, theme: ThemeName)`.

- **Added from the Task 2 live run and review (2026-12-14):**
  - **The Explain button gets a 1 px outline in `controlBorder`.** With a forced theme opposite to the site's (a dark pill on the Gemini app's dark page under forced Light, and the reverse), the solid Strong pill nearly disappeared. The control border is ≥ 3:1 on both surfaces, so the outline keeps it visible on any background.
  - **The "no colour outside theme.ts" scan is hardened first** (review minor T2-1): it missed `el.style.cssText = 'color: #f00; …'`, a value with an interpolation before the colour (`border: 1px solid ${w} #ccc;`), a value continuing on the next line (`box-shadow:\n  0 0 4px #ccc;`) and a declaration after an inline comment (`/* edge */ color: #ccc;`). All four become must-find cases, the existing false-positive cases (`#id` selectors and the like) stay must-not-find.
  - **`color-mix` (T2-5):** the scan allows it; the button's hover is restyled here, so decide: either the hover is made from table tokens only, or `color-mix` of two `var(--gl-*)` stays allowed and the plan says so.
- [ ] **Step 1: Failing tests:** `the mark has no tile`, `fills and strokes are currentColor or none`, `the button is 28 px tall with the mark and "Explain"`, `the button takes the dark look on a dark page`, `the button has a 1 px controlBorder outline in both themes`, `the scan finds a colour in a style string, after an interpolation, on a continued line and after a comment`.
- [ ] **Step 2:** Implement (solid Strong pill, Strong-text words, mark at 16 px, 1 px controlBorder outline). Live: V12-L1, V12-T10.
- [ ] **Step 3:** Suite, compile, build. Commit.

### Task 4: Popup structure and every state's look (new work 4)

**Interfaces:**
- Consumes: Tasks 2 and 3.
- Produces:
  - `PopupHandle.open(anchorRect: DOMRect, handlers: PopupHandlers, view: { theme: ThemeName; quote: string })`;
  - `PopupHandle.setLevelBadge(text: string)`;
  - `PopupHandle.setFooter(line: { short: string; full: string })` (replaces `setContextNote`);
  - `footerLine(report: PromptReport, coverage: Coverage, thread: ThreadReport | null): { short: string; full: string }`;
  - `SIMPLICITY_LEVELS[n].badge`.

- [ ] **Step 1: Failing tests** (`popup.test.ts`, `footerLine.test.ts`):
  - `loading shows 3 placeholder lines and "Reading the chat…"`
  - `streaming shows the caret; done removes it`
  - `the quote is the selection text, cut by CSS, set as text`
  - `the quote is absent while loading, on errors and on first run`
  - `the badge shows the level name; none at level 0`
  - `questions are Soft bubbles on the right`
  - `a note replaces the short line; ⓘ shows the full text`
  - `the full text equals today's note exactly`
  - `Simplify is an outlined pill in controlBorder; × is an icon with a tooltip`
  - `CSS uses only var(--gl-*)`
- [ ] **Step 2:** Implement `popupStyle.ts` and the new DOM (sizes from section 12).
- [ ] **Step 3:** Compare each state against pictures 02–07 in both themes (Playwright screenshot of a hand-built page; nothing checked in). Suite, compile, build. Commit.

### Task 5: Motion, scrolling details, accessibility (new work 4)

- [ ] **Step 1: Failing tests:**
  - `open fades and grows 150 ms; close fades 100 ms`
  - `reduce-motion: no animation, still shimmer, steady caret`
  - `the ↓ New pill appears only when scrolled up during streaming, and scrolls down on click`
  - `bottom fade only when there is more`
  - `role=dialog named Explanation; answer in a polite live region`
  - `focus stays on the page for a fresh popup; returns to the page on close after clicking in`
  - `every button ≥ 24 × 24`
  - **From the Task 4 live run (2026-12-14):**
    - `a gap or fade under the quote line, so thread text never shows half a line under it`: when the thread scrolls, its text slides under the pinned quote line with half a line showing. Add a small gap or a fade below the quote line.
    - `a follow-up answer that arrives below the visible area brings up "↓ New" (or scrolls to it when the view was already at the bottom)`: once, in dark mode, a follow-up answer arrived below the visible area and the thread did not scroll to it. The "↓ New" rule must cover a follow-up answer, not only the first explanation: if the view was at the bottom when the follow-up was sent, it follows the new text; if the user had scrolled up, "↓ New" appears.
    - `the disabled Simplify is visibly different from the enabled one in light mode` (Task 4 review minor; seen live while loading).
  - `after Escape, a mouse-up or key-up with text still selected shows the Explain button again` (decided 2026-12-14, from the Task 2 live run): when text is still selected, the button is hidden and no popup is open, a `mouseup` or `keyup` shows the button again (at the selection, with its theme). Escape still dismisses it until that next click or key. Also tested: no re-show while a popup is open; no re-show for a collapsed or empty selection, or one touching our own popup or button; Escape itself (its keyup) does not bring it back.
- **Why (2026-12-14):** on ChatGPT, after closing a popup with Escape, press-dragging inside the still-selected words left the button hidden. The button only appears on a `selectionchange`, and a press-drag inside an existing selection starts Chrome's drag-and-drop of that text, so the selection never changes (inferred from the code, not reproduced).
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Suite, compile, build. Commit.

### Task 6: Follow-up box hidden until asked (new work 3)

**Interfaces:**
- Produces: `ComposerView = { mode: 'hidden' | 'button' | 'box'; canSend: boolean }`, and `composerView(state: ThreadState, ui: { boxOpened: boolean; sentAny: boolean })`.

- [ ] **Step 1: Failing tests:** one per row of section 11's table, plus:
  - `/ opens the box only when the popup has focus`
  - `Esc in an empty box closes the box, not the popup`
  - `Esc in an empty box after a send closes the popup`
  - `a draft survives Esc and a click elsewhere`
  - `the arrow is faded while empty`
  - `Enter on the button opens the box with focus`
- [ ] **Step 2:** Implement in `threadState.ts` and `popup.ts`.
- [ ] **Step 3:** Suite, compile, build. Commit.

### Task 7: Errors, banners, first run, open settings (items 5, 8; D6, D7, D10, D11; M2, M4)

**Interfaces:**
- Produces:
  - `type GeminiErrorKind = 'no-key' | 'bad-key' | 'quota' | 'bad-model' | 'bad-request' | 'server' | 'blocked' | 'offline' | 'timeout' | 'connection-lost' | 'extension-updated' | 'no-text' | 'unknown'`;
  - **`extension-updated` (added 2026-12-14, from the Task 2 live run):** a tab whose content script outlived an extension reload showed "Could not prepare the explanation: Extension context invalidated." Any "Extension context invalidated" error, whether thrown while preparing (storage, `chrome.runtime`) or when connecting, becomes this kind, with the sentence "Gloss-AI was updated. Reload this tab to keep using it." Test: `classifyThrown` maps an `Error('Extension context invalidated.')` to `extension-updated`, and the session shows that sentence when `prepare` or `connect` throws it.
  - `class GeminiApiError extends Error { kind: GeminiErrorKind; detail: string }`;
  - `classifyHttpError(status: number, body: string): { kind: GeminiErrorKind; quotaScope: 'day' | 'minute' | null }`;
  - `classifyThrown(error: unknown, online: boolean): GeminiErrorKind`;
  - `errorCopy(kind: GeminiErrorKind, quotaScope: 'day' | 'minute' | null): { sentence: string; action: 'open-settings' | 'retry' | null }`;
  - `explain-error = { type, requestId, kind, detail }`;
  - `OpenOptionsRequest = { type: 'gloss-open-options' }`;
  - `ThreadEvent` gains `{ type: 'retry' }`;
  - `PopupHandle.showErrorBanner(sentence: string, action: { label: string; run(): void } | null, where: 'top' | 'above-answer' | 'thread-end')`;
  - `PopupHandle.showFirstRun(onOpenSettings: () => void, keyUrl: string)`.

- [ ] **Step 1: Failing tests:** section 5's list, plus section 8's session test, plus `Try again after a failed first explanation keeps a draft` (M2).
- [ ] **Step 2:** Implement in this order: classifier, provider, messaging + background (open-options listener), copy, call, thread, popup, session. Add the `open_in_tab` meta.
- [ ] **Step 3:** Suite, compile, build; check that the built `manifest.json` has `"open_in_tab": true`. Commit.

### Task 8: Placement (item 1; D1 C, D2 A/B)

**Interfaces:**
- Produces:
  - `placePopup(anchor: { rect: Rect; lastLine: Rect; message: Rect | null }, viewport: { width: number; height: number }, chrome: { header: number; footer: number }): Placement`;
  - `Placement = { mode: 'side' | 'below' | 'above' | 'sheet' | 'overlay'; left: number; width: number; top: number | null; bottom: number | null; maxHeight: number }`;
  - `POPUP_WIDTH = 420`, `MAX_HEIGHT_FRACTION = 0.6`, `MAX_HEIGHT = 560`, `NARROW_WIDTH = 720`, `SHEET_WIDTH = 480`, `SHEET_HEIGHT_FRACTION = 0.4`.

- [ ] **Step 1: Failing tests:** section 1's list.
- [ ] **Step 2:** Implement, including click-time anchor, client size, and re-place on resize/zoom.
- [ ] **Step 3:** Suite, compile, build. Commit.

### Task 9: Drag, keyboard move, snap back, resize (new work 2)

**Interfaces:**
- Consumes: `placePopup` (Task 8).
- Produces:
  - `DRAG_THRESHOLD = 4`, `KEY_STEP = 16`, `EDGE_MARGIN = 8`, `MIN_SIZE = { width: 280, height: 200 }`;
  - `clampToViewport(box: Rect, viewport): Rect`;
  - `isDrag(dx: number, dy: number): boolean`;
  - `PopupHandle.onMoved(listener: () => void)`;
  - `PopupHandle.snapBack()`;
  - (added 2026-12-19) `resolvePopupSize(value): PopupSize | null`; `createPopup(ctx, sizeMemory?: PopupSizeMemory)`; in `src/options/storage.ts`: `getPopupSize`, `watchPopupSize`, `savePopupSize`, `clearPopupSize` (`local:popupSize`).

- [ ] **Step 1: Failing tests:** section 10's list, plus `a press on Simplify or × never starts a drag` (Review Focus 2).
- [ ] **Step 2:** Implement with pointer events and pointer capture on the header. Header text can't be selected; the cursor is a grab/grabbing hand; the corner handle resizes.
- [ ] **Step 3:** Suite, compile, build. Commit.
- [ ] **Step 4 (added by the user 2026-12-19, conflict 12 changed): the remembered size.** Failing tests first: saved on pointerup only; the next open uses it; the height acts as a maximum (a short answer stays short); clamped to a smaller window without overwriting the saved size; the sheet ignores it; a double-click on the handle and the options button both reset and clear it; a bad or missing stored value falls back to the default. Then `local:popupSize` in `storage.ts` (read once, followed by a storage watch, like the theme), the popup's size memory, the options page's "Reset popup size" button. Suite, compile, build. Commit.

### Task 10: Follow on scroll (item 4; D3 A)

**Interfaces:**
- Consumes: `placePopup`, the moved flag (Task 9).
- Produces:
  - `followAnchor(anchor: Rect | null, viewport, state: { kept: boolean; moved: boolean; sheet: boolean; side: 'side' | 'below' | 'above' }): FollowAction`;
  - `FollowAction = { kind: 'place'; placement: Placement } | { kind: 'close' } | { kind: 'dock'; edge: 'top' | 'bottom' } | { kind: 'stay' }`;
  - `PopupHandle.reposition(action: FollowAction)`;
  - `saveTextAnchor(range: Range, message: SiteMessage): TextAnchor` and `reanchor(anchor: TextAnchor, messages: SiteMessage[]): Range | null` in `src/content/ui/anchor.ts` (section 4, "Sending a message in the chat").

- [x] **Step 1:** Browser check (Playwright, a hand-built page): does a `document` capture `scroll` listener hear an inner element's scroll, does it hear a scroller added after it was registered, and does it NOT hear a scroll inside the popup's shadow root? Record the result here. If the last part fails, filter on our host.
  - **Result (2026-12-19, Playwright's Chromium 159, a synthetic page, no extension):** a capture, passive `scroll` listener on `document` heard an inner scroller present before it (`inner`), a scroller added after it was registered (`late`), and the window's own scroll (target `document`). A scroll of an element inside an open shadow root (host appended last to `<body>`, as WXT does) was **not** heard by `document` (the scroll event is not composed); a capture listener on the shadow root itself heard it (control). So all three parts hold; the host filter is kept anyway as a cheap guard.
  - **No lag, checked too:** a `requestAnimationFrame` scheduled from the scroll event ran in the same rendering update as the scroll's dispatch (5 of 5 scrolls), so following is placed in the frame the page scrolled in.
- [x] **Step 2: Failing tests:** section 4's table, and `anchor.test.ts`.
- [x] **Step 3:** Implement (capture, passive, at most once per frame, ignore under 2 px; a collapsed or disconnected range is re-anchored once before it counts as off screen; no reference to any scroller is kept). Suite, compile, build. Commit.
- **Built (2026-12-19), interface notes:** `followAnchor` takes the whole `PopupAnchor` (a placement needs the last line and the message rect), plus the chrome and the remembered size; `state.side` may be null (a resize or zoom: the D1 rules choose afresh; a scroll keeps the side via `placePopup`'s new `keep` argument). `anchorReader(range, message, messages)` in `anchor.ts` is what `index.ts` gives the popup as `reread`. Rulings (report `task-10-report.md`): a highlight that can't be found again counts as off screen, so a fresh popup closes on a resize too (Task 8's "keep the last anchor" is gone); a kept popup whose highlight can't be found docks (controller ruling, fix round 1, M2: to the edge it was last seen going off, else the edge nearer where it was last seen; a moved popup still stays put, a fresh one closes); once moved, a popup stays kept after a snap back (for the user to accept: it extends conflict 11); off screen is vertical only. Fix round 1 also: a failed re-anchor is retried at most once per 250 ms (`REANCHOR_RETRY_MS`) or on a resize or zoom; the per-frame check walks only the source message; nothing is re-placed during a press on the header or the corner (applied when it ends); a failure reading the messages is logged once per popup. Fix round 2 (N1): after a failed re-anchor a kept popup is placed again once, 250 ms later, through the normal follow path (re-armed only by another failure; cancelled on close, on success, deferred by a press).

### Task 11: Close on chat switch (item 3; D4 A)

**Interfaces:**
- Produces: `isChatSwitch(clickId: string | null, currentId: string | null): boolean`.

- [ ] **Step 1: Failing tests:** section 3's list.
- [ ] **Step 2:** Implement the 500 ms check inside the session.
- [ ] **Step 3:** Suite, compile, build. Commit.

### Task G: the Gemini app's new layout (2026-12)

From about 2026-12-16 the Gemini app renders chats with a new structure, and every Explain there was refused ("I can't tell which chat this page is showing yet"). Captures: `fixtures/gemini-app-2026-12-content.html`, `-streaming`, `-stopped`, `-sources` and `gemini-app-chip-2026-12.html` (tracked 2026-12-20 after the scan, as captured), with the probe results in `docs/superpowers/v12-gemini-capture-results.md` and the capture request in `docs/superpowers/v12-gemini-layout-capture.md`. Brief `task-g-brief.md`, report `task-g-report.md`.

**Facts used (all from the captures):**
- The scroll area is `div[data-chat-scrollport]`; the conversation is the `article` inside it. The old custom elements (`infinite-scroller`, `user-query`, `model-response`, `message-content`) are gone. Classes are generated, and the article's `aria-label` is English: neither is selected by.
- A message is `section[data-test-id="user-query"]` or `section[data-test-id="model-response"]`, in chat order. The answer body is `[data-model-response-turn-id]` (`r_<hex>`, durable across reloads); the question's text is `[data-testid="user-prompt-bubble"] > [data-testid="user-prompt-content"]`.
- An answer section's `data-turn-status` goes `pending` → `streaming` → `settled`; the answer id arrives partway through writing. A stopped answer also ends `settled`; the only sign is `div[data-suppress-highlight-to-ask][role="status"]` inside the body.
- Redo and Edit replace the last question and answer sections (a new answer id). Sending keeps every older answer's nodes and appends two sections.
- Each answer section's own `jslog` names the chat in the same base64 format as before. On a switch the address changes first, the old article stays for about 186 ms, then the whole article is replaced (its parent stays); a first visit shows an empty conversation for about 470 ms.
- Turns are never unmounted, but each has `content-visibility: auto`: off screen, nothing is rendered.
- Answer text is split into `span[data-stream-chunk]` pieces whose edges can fall inside a word.

**Decisions:**
- **Both layouts are kept**, picked per page by which root exists (a scroll area means the 2026-12 layout). The cost was small: one `Layout` object per layout in `geminiApp.ts` (roots, turns, watch target, the turn at an element) and new named exclusions in the shared reader. All old fixtures' tests pass unchanged except the `observedAttributes` list.
- **A turn** is a question section and the answer section after it, its identity the answer id. **Finished** = `settled` AND the id (decision 10 for this layout); anything else, or no status, is "still being written", and an unknown status value is logged once (the value only). A question with no answer after it is an unfinished turn: the window stops there. Positions still come from `TurnSequence` with `keepsEverything`; the id contract is unchanged.
- **The guard** reads ONE carrier per answer, the answer section's own `jslog`, judged per article. During a switch the old article names the old chat, so the page waits (with the same log line, now "per conversation"), and it reads the new chat the moment the new article is there.
- **The transcript root** is the scroll area, which a switch keeps, so the indexer's observer stays on the live page. The tracker and the indexer also watch `data-turn-status` and `data-model-response-turn-id`.
- **The reader** walks the sections with new named exclusions, each seen in a 2026-12 fixture: the response action bar, the question actions, the status notice (the stop line), the code label and buttons, the citation chip (`[data-hide-from-message-actions]` directly in an `inline_citations` stream block), the list marker (`li > [data-hide-from-message-actions]`; the reader writes its own marker) and the table options button. Inline links are read. Display math is a `div[data-math]` (its MathML says `display="block"`), inline math a `span`; both are read once from `data-math`. A paragraph in a table cell belongs to its row's block. Stream chunks never add or drop a space.
- **Unknown parts:** text beside an answer's body in its section (where a thinking panel or a version switcher would likely sit; neither captured) is LEFT OUT by a named rule and reported by the debug log, because thinking must never be read (decision 3) and an answer's own text is in its body. Text inside the body from an unknown stream block, a part the site marks as not message text, or a button is still read (an unfamiliar layout loses nothing) but reported as unfamiliar and fails the accounting test.
- **The stopped note** comes from the status notice, a note only (decision 11).
- **No chip avoidance here:** Task 12 builds it for all three sites (its Step 1 now names the new chip).

**Open items:** the thinking panel, a generated image, code the model ran and an attached file are not captured in this layout (the old exclusions stay for the old one); neither is the version switcher after a Redo, nor how a question with line breaks or blank lines is drawn (each `p` of the question is read as a line); what an answer section holds before its id arrives; the chip at other sizes, themes and widths.

### Task 12: The Explain button vs chips (item 2; D5 A)

**Interfaces:**
- Produces:
  - `SiteAdapter.getSelectionChipRects?(): DOMRect[]` (its doc says it may only move our button);
  - `placeExplainButton(selection: { rect: Rect; lastLine: Rect }, chips: Rect[], viewport, button: { width: number; height: number }): { left: number; top: number }`.

- [x] **Step 1:** The P2 fixtures were scanned on 2026-12-13 (clean; the Gemini app's trimmed to the chip). You look at them once; then they are tracked.
  - **The Gemini app changed its layout (Task G, 2026-12-20).** In the 2026-12 layout its chip is a portal at the end of `<body>`: `body > div[data-base-ui-portal] > div[role="presentation"][data-side] > div[role="toolbar"]` (132 × 48, 8 px under the selection, about 0.44 s after mouseup; one size, dark theme, wide window probed). Its fixture is `gemini-app-chip-2026-12.html`, untracked until your decision after the scan. `gemini-app-chip.html` (`highlight-to-ask-menu`) is the OLD layout's chip; keep both, as the adapter keeps both layouts. Classes there are generated: select by the attributes above, never by class or by the English `aria-label`.
- [x] **Step 2: Failing tests:** section 2's list.
- [x] **Step 3:** Implement the chip readers, `placeExplainButton`, the mutation-observer re-placing while the button shows, and the D13 scroll behaviour. Suite (golden unchanged), compile, build. Commit.

### Task 13: Mixed formula selection (item 6; D12 A)

**Interfaces:**
- Produces: `highlightWithFormulas(range: SelectionBoundaries, formulaOf: (node: Node) => Element | null, formulaSource: (formula: Element) => string): string | null`.

- [ ] **Step 1: Failing tests:** section 6's list.
- [ ] **Step 2:** Implement; each adapter tries the single-formula rule first, then this.
- [ ] **Step 3:** Suite (golden unchanged), compile, build. Commit.

### Task 14: v10 leftovers M1, M8

- [ ] **Step 1: Failing tests:**
  - `Escape during IME composition does not close the popup or the box`
  - `Space and Enter on Simplify, Send, × and Ask a follow-up do not reach the page`
  - `Escape on a popup button still closes the popup`
- [ ] **Step 2:** One `keydown`/`keyup` listener on the popup root handles Escape (with section 11's box rules) and stops propagation.
- [ ] **Step 3:** Suite, compile, build. Commit.

### Task 15: Independent review

- [ ] A fresh reviewer reads the whole branch against this plan and the spec pictures. Findings are fixed test-first and recorded here.

### Task 16: Live checklist (you) and docs

- [ ] You run the checklist below. Results go here, and CLAUDE.md "Current status" is updated after your OK.

---

## Live checklist (you)

**Unless a line says otherwise, run each line on claude.ai (C), ChatGPT (G) and the Gemini app (A), in the site's light theme and its dark theme, in a wide window (≥ 1200 px).** Lines marked [N] also run in a narrow window (~560 px), and lines marked [S] under 480 px. Each place to look is its own line.

**Baseline (every version):**
- V12-B0a: B1, Explain gives a correct explanation.
- V12-B0b: `__glossSearch`, `__glossHybrid` and `__glossPrompt` print as before.
- V12-B0c: B2, a real `__glossPrompt()` report: the message numbers, question and nearby messages are right.

**Theme (section 9):**
- **Task 2 live results (2026-12-14):** V12-T1/T2 passed on ChatGPT and the Gemini app, light and dark (light site: dark Explain pill, white popup; dark site: light pill, mid-grey popup). V12-T3 passed on the Gemini app (both forced settings, applied without a tab reload). V12-T5 passed. V12-T6 not tested (no Brave installed): open. V12-T7 moved to Task 7.
- V12-T1: with the setting on Auto, the popup and the Explain button match the site's light theme.
- V12-T2: switch the site to dark: the next popup and button are dark.
- V12-T3: setting Light on a dark site: the popup is light. Setting Dark on a light site: dark.
- V12-T4: no colour anywhere: only greys (look at every state below). **Run after Task 5:** until Task 5's Strong focus ring lands, Chrome's default (often blue) focus ring shows on focused popup controls.
- V12-T5: the dark popup is a lighter grey than the page behind it, with a visible outline and no heavy shadow.
- V12-T6 (from the Task 2 review): in Brave with Shields on (fingerprinting blocking in its default mode, and once in strict mode), Auto still picks the site's theme. Brave perturbs canvas readback, which `parseCssColor` uses; only the look can be wrong.
- V12-T7: an error (for example a wrong API key) is grey, not red (no accent colour). **Checked with Task 7's error banners** (moved there 2026-12-14).
- V12-T8 (renumbered from a second V12-T6): the outlines of Simplify, Ask a follow-up, Get a free key and the unfocused follow-up box are clearly visible (the control border); dividers stay soft.

**The mark and the Explain button (sections 13, 2):**
- **Task 3 live results (2026-12-14, the Gemini app):** V12-T10 passed in all four combinations (all 28 px with the outline; computed 0.8 px at 125 % Windows scaling). V12-L1 passed for the Explain button (sharp at 100 % and 200 %); its popup-header and first-run-card parts come with Tasks 4 and 7.
- V12-T10 (renumbered 2026-12-14 from a second V12-T9; Task 3, from the Task 2 live run): the Explain button stays clearly visible in all four combinations: Auto or forced Light on a light page, Auto or forced Dark on a dark page, forced Light on a dark page, forced Dark on a light page (its 1 px control-border outline).
- V12-L1: the mark (bubble + highlighted line) in the popup header, on the Explain button and on the first-run card, sharp at 100 % and 200 % zoom.
- V12-B1: the button is a solid pill (dark on light pages, light on dark), 28 px tall, mark + "Explain".
- V12-B2: one word, three lines: our button and the site's chip both fully visible. [N]
- V12-B3: near the top and the bottom of the window: both visible.
- V12-B4: after the chip appears late (ChatGPT, about 320 ms), our button is not under it.
- V12-B4a: (A) a one-word and a three-line selection higher up, where the Ask Gemini chip shows **below**: our button is clear of it.
- V12-B4b (Task 12): on the Gemini app (2026-12 layout), a selection where Ask Gemini shows below: our button is clear of it, with a visible gap, not touching.
- V12-B4c (Task 12): the same near the bottom of the window, if the chip flips above there (not captured): our button is clear of it, with a visible gap.
- V12-B6 (Task 12, from the Task 3 live run 2026-12-14): change the page zoom (100 % → 200 %) with the Explain button showing: it is placed again under the selection. Seen before the fix: it stayed at its old screen spot and ended up over the Gemini app's composer.
- V12-B5: scroll with the Explain button showing: it moves with the selection, hides when the selection leaves the screen or when the words go under the site's header or composer, and comes back with it (D13 A); it is never left over unrelated text.

**Every state (section 12):**
- **Task 4 live results (2026-12-14; the Gemini app with the theme forced Dark then Light; ChatGPT for V6a):** V12-V1, V3 (its "Ask a follow-up" half waits for Task 6), V4, V5, V7 and the regression (Explain, Simplify, a follow-up) passed in both themes. V12-V6 passed; V12-V6a partly: after an edit the short line shows the "changed earlier" note, ⓘ ("Show full context") opens the full note unchanged, and no "+N more" shows when nothing else is at warning level. **The "+1 more" path was not reachable in a short chat: re-check on a long chat in Task 16 (the final live pass).** V12-V2 not caught (the answers arrived too fast to see the caret). V12-L1's header part rests on Task 3's check of the same mark.
- V12-V1: loading: 3 grey lines, "Reading the chat…", Simplify greyed, no button or box.
- V12-V2: streaming: the caret at the end; no Ask a follow-up.
- V12-V3: finished: the quote line, the answer, "Ask a follow-up" at the right of the footer.
- V12-V4: after Simplify: the level badge ("simpler"); at the simplest level Simplify is greyed.
- V12-V5: a thread: your question in a grey bubble on the right, the answer on the left.
- V12-V6: a note (for example index catching up) replaces the footer line; ⓘ shows the full text.
- V12-V6a (Task 4 fix, decided 2026-12-14): on ChatGPT, edit an earlier message (so the page-wide "this chat changed earlier on this page" note is set), then jump with the scrollbar to a part of the chat not connected to the indexed part and Explain there: the short line shows this click's warning (only nearby messages were used), not the "changed earlier" note, and the ⓘ button reads "ⓘ +1 more"; clicking "+1 more" opens the full text, which still holds both. A click with no warning shows no "+N more".
- V12-V6b: a highlight whose question is not loaded (claude.ai, scrolled so the question row is unmounted, if reachable) shows "the question … isn't loaded" on the short line.
- V12-V7: a long answer: the thin scrollbar on hover, the fade at the bottom.
- V12-V8: a long answer streaming: the "↓ New" pill appears (since the Batch A fix round, without scrolling up: the view stays at the answer's start); clicking it goes down and follows.
- V12-V9: open and close: a quick fade (and a small grow on open).
- V12-V10: Windows reduce-motion on: no animation at all, the placeholder lines still.
- V12-V11: Tab through the popup: a visible 2 px focus ring on each control.
- V12-V12: a fresh popup leaves the caret in the chat's own box; after clicking into the popup and closing it, focus is back on the page.
- V12-V14 (Task 5, from the Task 4 live run): scroll a thread: no half line of text shows under the quote line (a gap or fade).
- V12-V15 (Task 5; rule changed in the Batch A fix round, item 4): send a follow-up: its question line comes to the top of the thread (unless the question and its answer fit in view, then nothing scrolls), and the answer is NOT followed: "↓ New" appears while text lands below; clicking it (or scrolling to the bottom by hand) follows the rest of that answer. When the answer finishes, the pill goes and the bottom fade shows there is more.
- V12-V15a (Batch A fix, item 4): a fresh Explain with a long answer: the view stays at the answer's first line while it streams, "↓ New" shows, and at the end you are at the start of the answer, not its end. A short answer: nothing scrolls, no pill.
- V12-V15b (Batch A fix, item 4): scroll to the end of a long answer, then Simplify: when the rewrite arrives, its first line is at the top of the thread; it is not followed ("↓ New" shows text below).
- V12-V16 (Task 5): in light mode, while loading, the greyed Simplify is clearly different from the enabled one.
- V12-V13 (Task 5, decided 2026-12-14): on ChatGPT, close a popup with Escape, then press-drag inside the same selected words: the Explain button comes back. Pressing Escape alone does not bring it back.

**Follow-up box (section 11):**
- V12-U1: no box while loading or streaming.
- V12-U2: the button appears when the answer finishes.
- V12-U3: clicking it shows the box, focused, with a dark (or light) outline; the arrow is faded.
- V12-U4: Esc in the empty box brings the button back; the popup stays.
- V12-U5: type something, Esc and click elsewhere in the popup: the text stays.
- V12-U6: after sending, the box stays open.
- V12-U7: **/** with the popup focused opens the box.
  - V12-U7a (Task 16a fix 1, found live 2026-12-23: ChatGPT also typed "/" into its composer): the same on ChatGPT and the Gemini app, with focus on Simplify, then on the header: nothing appears in the site's composer.
  - V12-U7b (Task 16a fix round 1): press "a" with focus on Simplify, then on the header (ChatGPT and the Gemini app): nothing appears in the site's composer. Then type "abc" in our box: it appears there.
  - V12-U7c (Task 16b review, Minor 2): on ChatGPT, Tab to the Explain button (selection showing) and press "a": nothing appears in ChatGPT's composer. If it does, the page-world guard's host check widens to the button (a one-line change).
- V12-U8: no button on an error banner or the first-run card.

**Placement (section 1):**
- V12-P1 (G2, from the user's live run 2026-12-19): in a wide window on ChatGPT and claude.ai, highlight in an answer. The popup goes on the answer's right only when that margin fits it; otherwise below or above. It never opens on the left or over the sidebar.
  - V12-P1a (G2): highlight in your own question. The popup opens below or above, never beside.
- V12-P12 (G2, nit B): with a saved tall size, highlight low on the screen. The popup opens above when below can't hold your height and above has more room.
- V12-P13 (partly failed 2026-12-20, fixed in Task G3): drag the corner until the popup is at its narrowest (280 px). When the answer is finished, the footer's context line is in full, on a row of its own (not cut to "Whole chat / · 6…").
  - V12-P13a: "Ask a follow-up" is on the row below it, at the right.
  - V12-P13b: at the default width (420 px) the line and the button share one row, as before.
  - V12-P13c: highlight near the bottom of the screen, so the popup opens ABOVE it; while the answer is still being written, drag the corner to make the popup narrower. When the answer and the footer have finished growing, the popup's bottom edge is still above the highlight.
  - V12-P13d: the same popup: drag the corner down over the highlight and let go: the bottom edge goes back above the highlight.
  - V12-P13e: after the narrow popup's answer is finished, at least a few lines of the answer are visible (the footer never takes all the room).
  - V12-P13f: make the browser window short (about 600 px of page height) with the popup at 280 px wide, and highlight something near the middle of the screen. When the footer arrives, the popup does not cover the highlight.
  - V12-P13g: the same popup, when its context line does not fit in full: the line scrolls inside the footer (mouse wheel over it) and can be read to its end.
  - V12-P13h: in a window so short that the line and the button share one row, the button shows only its speech bubble; its tooltip says "Ask a follow-up", and a click opens the box.
  - V12-P13i: popup above its highlight: while the answer is still being written, drag the corner up to make the popup much shorter. When the footer arrives, the popup is still above the highlight, not below it.
  - V12-P13j: while the context line scrolls (P13g), press Tab from the ⓘ button: the line gets the focus ring, and the arrow keys scroll it, not the page.
- V12-P2: [N] the popup is 70 % of the width, below the highlight, fully on screen.
- V12-P3: [S] a sheet at the bottom; with the highlight in the bottom half, at the top; no grip.
- V12-P4: a highlight near the bottom and near the top edge: fully on screen, footer visible.
- V12-P5: a highlight at the right edge: nothing under the scrollbar.
- V12-P6: a tiny window (~400 px tall): the whole popup on screen.
- V12-P7: resize and zoom with a popup open: it stays on screen.
- V12-P9 (Task 8, from the Task 3 live run 2026-12-14): change the page zoom (100 % → 200 % and back) with a popup open: it is placed again beside or below its highlight, not left at its old screen spot.
- V12-P8: [N] about 635 × 618, a line in the middle of the screen: the thread shows more than P1 saw (the Gemini app 5 lines, ChatGPT 4; the follow-up box is hidden at open), and the footer is whole.
- V12-P10 (Task 8): a highlight with just enough room below for a short popup (a line about a third of a short window from the bottom): when the first words arrive, the popup does not move (the quote line's room was kept at open). Then click "Ask a follow-up": if the box no longer fits below, the popup moves above the highlight; either way the box and the footer are whole, nothing cut off at the bottom.
- V12-P11 (Task 8, Task 4 review M3): in the same tight spot, open the ⓘ full context: the thread keeps at least 80 px (about 2 lines of text inside its 16 px padding), the opened text scrolls inside its own box, and the footer is whole. If it cannot fit even one line of that text, the popup moves above instead.

**Drag (section 10):**
- V12-D1: drag by the header: an open hand, then a closed hand; the popup moves.
- V12-D2: it cannot leave the window (8 px margin).
- V12-D3: a click on Simplify or × still works (no accidental drag).
- V12-D4: once moved, scroll the page: the popup stays put and does not close.
- V12-D5: once moved, the quote line still shows what it explains.
- V12-D6: double-click the header: it goes back next to the highlight and follows again.
- V12-D7: Tab to the grip, arrow keys move it 16 px; Enter puts it back.
- V12-D8: resize from the bottom-right corner; it stops at 280 × 200 and at the window edge.
  - V12-D8a (Task 9 fix round 0, conflict 12): a resize alone does not keep it: click elsewhere on the page and it closes (nothing typed, not dragged).
  - V12-D8b: resize it, then resize the window (or zoom): it goes back next to its highlight at the width you gave it, no taller than the height you gave it (shorter when the answer is short), never with its footer cut off.
  - V12-D8c: resize it, drag it, then double-click the header: it goes back next to the highlight and keeps the size you gave it.
- V12-D9: [S] no drag and no resize on the sheet.
- V12-D10 (added in Task 9): with the explained words still selected, drag the popup by its header: the page's selection is unchanged (still highlighted, the same words) and no Explain button appears. Separately: open an empty follow-up box, then drag the header: the box stays open (the drag's click is not a click).
- V12-D11 (the user, 2026-12-19): resize the popup, close it, explain again: the new popup has the same size (also in another tab, and on another site).
  - V12-D11a (Task 9 fix round 1, I1): on a short answer, drag the corner only sideways (wider): the next popup is that wide, and a long answer in it still grows to the earlier height (or the default), not to the short one.
  - V12-D11d (G2, the user's answer 2): clear the size in the settings page. In a short window, drag the corner sideways only. In a tall window, a long answer grows up to 560 px (less only when the window is shorter than 576 px, or the room left on that side is), not the short window's height. The 60 % of the window does not apply once a size is saved.
  - V12-D11e (G2, so neither is read as a bug): with nothing saved, drag the corner only up or down in a window under 720 px wide: when you let go, the popup becomes 420 px wide (it was 70 % of the window), because that is the width saved. Drag it only sideways in a short window: when you let go, its maximum height grows to 560 px or the room left, not 60 % of the window.
  - V12-D11b (fix round 1, M1): make the popup taller than its answer and let go: it shrinks back to its content at once; a longer answer (a follow-up) then grows up to the height you dragged, and scrolls.
  - V12-D11c (fix round 1, M5): Tab to the grip after moving the popup, press Space: it goes back next to its highlight and the page does not scroll.
- V12-D12 (the user, 2026-12-19): with a saved size, shrink the window: the popup fits it; grow the window back: the saved size returns.
- V12-D13 (the user, 2026-12-19): double-click the resize corner: the default size comes back, and it stays the default next time. The options page's "Reset popup size" does the same, and is greyed out when nothing is saved (also when the reset was done from a popup while the options page was open).
- V12-D14 (added in Task 9, was D11): once moved, click elsewhere on the page and press Escape in the chat's composer: the popup stays open (moved counts as kept, conflict 11); × still closes it.
- V12-D15 (added in Task 9, was D12): move the popup near the bottom right, then make the window smaller: it is pulled back inside, footer included; narrow the window under 480 px: it becomes the sheet; widen it again: it comes back where it was.

**Scrolling (section 4):**
- V12-F1: a fresh popup follows a small scroll, keeping its side, with no lag.
- V12-F2: a fresh popup closes when its highlight scrolls off.
- V12-F3: a kept popup docks to the edge when its highlight scrolls off.
- V12-F4: while a new answer streams and the site scrolls itself, nothing closes that shouldn't.
- V12-F5: (C) a long chat, scroll far away and back: no jump to a corner.
- V12-F6: scrolling inside the popup's thread doesn't move the popup.
- V12-F7: scroll back after docking: it follows again.
- V12-F8: claude.ai and ChatGPT, a highlight near the top of a chat, send a message in the chat: the page jumps; a fresh popup closes, a kept one docks; neither lands in a corner.
- V12-F9: the Gemini app, a kept popup (something typed), send a message in the chat: the popup stays beside its highlight while it is on screen, or docks; it never jumps to (0, 0); after the jump it still follows when you scroll (the new scroller is heard).
  - V12-F9a: the Gemini app, a kept popup, send a message and then do NOT scroll or resize: if the popup docked for a moment, within about a quarter of a second it goes back beside its highlight (while the highlight is on screen) by itself. **NOT APPLICABLE (2026-12-20):** the Gemini app no longer redraws its old answers when a message is sent, so the popup never docks for that reason.
- V12-F10: drag a popup away, scroll its highlight off screen, double-click the header: it docks to that edge (it does not close); scroll back: it follows again, and neither the scrolling nor a click on the page closed it.
- V12-F11: a kept popup, its highlight scrolled just below the window's bottom edge; make the window shorter (or zoom in): the popup docks to the bottom edge, it is never placed for the off-screen highlight. With a fresh popup the same resize closes it.
- V12-F12: a fresh popup on a long answer: scroll slowly with the wheel and with a trackpad: it moves with the text, no lag, no flip from above to below while above still has room.

**Chat switch (section 3):**
- V12-S1: a fresh popup, switch chats in the sidebar: it closes.
- V12-S2: a kept popup (a follow-up asked), switch: it closes.
- V12-S3: a moved popup, switch: it closes.
- V12-S4 (Task 11): after any of S1 to S3, the tab console shows one `[gloss-ai] the chat changed: the popup was closed.` (info level, no ids or text). A popup left open in the same chat for a minute, or through a switch that passes through no id (the Gemini app), is not closed by it. On ChatGPT, a switch from a brand-new chat (its `local-` id) to a saved one closes the popup.

**Errors (section 5); the popup and the console are separate lines:**
- V12-E1a: a wrong key: the grey banner, the warning icon, the bold sentence, Open settings.
- V12-E1b: the tab console shows the raw detail, with the `[gloss-ai]` prefix.
- V12-E2: Open settings opens the options page in a tab.
- V12-E3: a wrong model id: the bad-model sentence.
- V12-E4: offline: the offline sentence; back online, Try again works (one call).
- V12-E5: Simplify and a follow-up failing: the banner by the item, with Try again (fix round 2, I1); the old answer stays (Simplify) and the question goes back in the box (a follow-up). Try again sends one call: Simplify at the same level, or the same question (the box empties); with a per-day quota failure, no button.
- V12-E6: no raw JSON anywhere in the popup.
- V12-E7: banners in dark mode: grey, no colour, readable.

**Batch A fix round (2026-12-14, items 1–7):**
- V12-X1a (item 1, popup): when an answer is cut short (if it happens; it cannot be forced by hand), the popup shows "The answer was cut short." with Try again (a fresh Explain), or the same banner by the item, also with Try again (fix round 2, I1), with the old answer kept (Simplify) or the question back in the box (a follow-up). Never a half sentence shown as finished: no caret-less half answer with "Ask a follow-up" under it.
- V12-X1b (item 1, service worker console): after EVERY explanation, Simplify and follow-up, one line `[gloss-ai] Gemini API stream ended (model …): complete; finishReason STOP; body ended cleanly; N text chunks, M characters; usage prompt …, candidates …, thoughts …, total …`. Note whether it says `(CRLF line ends)`. On a cut answer it says what the finishReason was (or `none`) and how the body ended: copy that line into the report. It never contains prompt or answer text.
- V12-X1c (item 1): re-run the two live cases: the Gemini app follow-up "Explain that in more detail with a few examples, please." and, on ChatGPT, a plain Explain sent by Try again right after going back online. Read the service worker line for each.
- V12-X2a (item 2, ChatGPT): select words, click Explain: the Explain button does not come back while the popup is open (watch for a second or two; also press Shift, and click inside the popup).
- V12-X2b (item 2, tab console): if the button ever tried to come back for the explained words, the line `[gloss-ai] the Explain button stays hidden: a selectionchange reported the words the open popup explains.` shows; note whether it appears on ChatGPT.
- V12-X2c (item 2): with a sticky popup open (something typed), select different words in the chat: the Explain button still shows for them.
- V12-X2d (item 2): V12-V13 again (Escape, then a press-drag in the same words: the button comes back; Escape alone does not).
- V12-X3a (item 3, popup): on ChatGPT, Open settings on the bad-key banner, and on the first-run card: the options page opens (or, when already open in another window, that window comes to the front).
- V12-X3b (item 3, tab console): `[gloss-ai] Open settings pressed.`, then `[gloss-ai] the settings page was opened (via …).` — or `could not open the settings` with a reason. If nothing at all shows after a press, the click never reached the button: say so.
- V12-X3c (item 3, service worker console): `[gloss-ai] open-options received.`, then `opened via openOptionsPage` (and, if the page was already open, where it is and whether its window was brought to the front) or `fell back to tabs.create`, or `could not open the settings`.
- V12-X3d (item 3): with the options page open in a SECOND window and the chat window in front, press Open settings: the second window comes to the front with the options tab active.
- V12-X5a (item 5): a per-day quota 429 (if one happens): the banner "You've reached the Gemini API's free daily limit. It resets tomorrow." shows at once, with no Try again; the service worker shows one request, not five.
- V12-X5b (item 5): a per-minute 429: the per-minute sentence with Try again, after the retries (unchanged).
- V12-X6 (item 6): a local failure before the call (hard to force; for example the chat index unreadable): "Something went wrong while preparing the explanation." with Try again. A failure of the call itself still names the Gemini API.
- V12-X7a (item 7, popup): highlight something that can't be explained (a claude.ai tool row or source chip, the Gemini app's thinking, ChatGPT's interactive widget: a CAPTION line such as "Positive discriminant: 2 real roots" or a slider's letter label; a slider's VALUE is a text box, which Chrome never reports as a page selection, so it shows no button: a known limitation, Task 16a): the reason shows with the ⓘ icon, in normal-weight text, in a grey box; no warning icon, no bold.
- V12-X7b (item 7): a real failure (a wrong key) still shows the warning icon and the bold sentence.

**Batch A fix round 2 (2026-12-15, I1, M1, M3, M5, M6):**
- V12-Y1a (I1, popup): a failed Simplify (for example offline, then press Simplify): the banner above the answer has Try again; the old answer stays. Back online, Try again: the banner goes, one call (service worker: one stream-end line), the answer at the same level badge.
- V12-Y1b (I1, popup): a failed follow-up: the banner at the end of the thread has Try again, the question back in the box. Try again without touching the box: the banner goes, the question is sent again, the box empties.
- V12-Y1c (I1, popup): the same, but edit the box first (add a word): Try again sends the ORIGINAL question, and your edited draft stays in the box.
- V12-Y1d (I1): pressing Try again twice quickly sends one call.
- V12-Y2 (M1, popup): ask a short follow-up whose question fits on screen, scroll the thread up while its answer streams in: the view stays where you scrolled; "↓ New" shows.
- V12-Y3 (M3, service worker console): with the options page open in TWO windows, one of them the chat's window: Open settings moves no window, and the line says `the settings page is in tab …, window …, the focused window.`
- V12-Y5a (M5, service worker console): a request that fails before any answer arrives (a wrong key, offline, a per-day 429) still writes one `[gloss-ai] Gemini API stream ended (model …): <kind>; the stream never opened (HTTP <status>)` line (or `no HTTP response` when offline), with no body or prompt text.
- V12-Y5b (M5; wording changed in Batch B step 0, item 3): close the popup while an answer streams: the stream-end line says `cancelled by the reader; finishReason none; body read stopped by the cancel; N text chunks, M characters` and is an info line (not a yellow warning). It never says `aborted` or `body read failed`.
- V12-Y6 (M6): nothing to see; every complete answer still says `complete; finishReason STOP` (one-line events read as before).
- **Batch A fix round live results (2026-12-15; ChatGPT, the Gemini app, claude.ai; real key; Dark):**
  - **Passed:**
    - **X1c:** both old cut-off cases re-ran complete.
    - **X1b:** 15+ answers on `gemini-3.5-flash-lite`, every line `complete; finishReason STOP; body ended cleanly (CRLF line ends)`; no thinking tokens in usage; candidates 49–443.
    - **The likely cause of the two cut answers** is therefore the CRLF parsing gap (events were never split while streaming), not MAX_TOKENS.
    - **Y5a and Y5b.**
    - **The Explain button:** X2a, X2c, X2d.
    - **Open settings is fixed:** X3a–X3d and Y3.
    - **Scrolling:** V15, V15a, V15b, V8 and Y2.
    - **Try again by the item:** E5/Y1a, Y1b, Y1c, Y1d.
    - **The info style:** X7a (weight 400) and X7b (weight 600).
    - **Regression:** B1/B2 on all three sites.
  - **Not seen:** X1a (no cut happened), X2b (the case didn't come up), X5a, X6.
  - **Four small findings,** taken as Batch B step 0:
    1. **Escape with a popup open for OTHER words** blocks the press-drag re-show for the new selection. The block should apply only to the open popup's own words.
    2. **A failed Simplify** leaves the thread scrolled 16 px, with the banner's top under the top fade.
    3. **A user cancel's stream-end line** says "body read failed". It should say the reader cancelled, at info level.
    4. **A pasted key with stray characters** gave a 401 that read as a bad key.
- **Batch B step 0 live checks (the four findings above, fixed 2026-12-15):**
  - V12-Z1 (item 1): open a popup for some words, then select OTHER words (the button shows, V12-X2c). Press Escape (it hides). Press-drag inside the new selection: the button comes back. The same with a key press (a Shift keyup) and on a drag end. Then, with the popup still open for its own words, press-drag inside THOSE words: the button stays hidden (V12-X2a). With no popup open: Escape, then a press-drag in the selection brings the button back (V12-V13).
  - V12-Z2 (item 2): make a Simplify fail (offline, then press Simplify) with the thread near the top: the banner above the answer is fully visible with its top edge clear of the top fade, the thread at the very top when the banner is the first thing in it. With a long thread scrolled down, the banner's top is one fade's height (24 px) below the top of the thread. Make a follow-up fail: its banner at the end of the thread is whole, not under the bottom fade. A first explanation that fails: the banner at the top. Check each in light and dark, and with reduce-motion on (the scroll is instant either way).
  - V12-Z3 (item 3, service worker console): close the popup while an answer streams: `[gloss-ai] Gemini API stream ended (model …): cancelled by the reader; finishReason none; body read stopped by the cancel; …` at info level (not yellow). Close it before any text arrives, and press Simplify then close: the same word, `the stream never opened (…)` when the stream had not opened. A real network drop mid-answer still says `body read failed` as a warning.
  - V12-Z4 (item 4, options page): paste a key with a line break inside, or wrapped in quotes, or as `GEMINI_API_KEY=AIza…`, and Save: the field shows the cleaned key and the line "Removed spaces or hidden characters from the pasted key." appears; Explain works with it (no 401). Paste `abc123` and Save: it is saved, with the note "This doesn't look like a Gemini API key (they usually start with AIza). Check that you copied the whole key." A normal key: no notes. Typing in the field removes the notes. The console and the page never show the key. A key saved earlier with stray characters now works without re-saving.

**Formulas (section 6), reading `__glossPrompt()`'s `<highlight>`:**
- V12-M1: word + whole inline formula + word: `$…$` between the words.
- V12-M2: a selection starting inside a formula: that formula as its glyphs, once (not its MathML and glyphs together), whole ones replaced by TeX (changed in Task 15, I2).
- V12-M3: a whole formula alone: still its TeX.

**claude.ai tool-use answers (section 14), claude.ai only, light and dark:**
- V12-C1: highlight answer text after a tool row: a normal explanation (no "more than one text body").
- V12-C2: highlight inside a tool row: the one-sentence reason.
- V12-C3: `__glossPrompt()` on that answer: the message holds every body in order and no tool-row text; the message numbers are right.
- V12-C4: highlight in the answer after a tool-use answer: the tool-use answer appears as a nearby message (before, it was missing).
- V12-C5: `__glossDumpChunks()`: the tool-use answer is indexed.
- V12-C6: a web-search answer with source chips: `__glossPrompt()` shows the sentences without "sciencedaily.com +3"-style text.
- V12-C7: highlight only a source chip: the one-sentence reason.
- V12-C8: open a tool row (click it so its details show), then `__glossPrompt()` on that answer: the same text as before opening it.
- V12-C9 (found live 2026-12-13, Task 0b fix 2): drag from the blank space right after a paragraph that ends in a source chip ("…sciencedaily.com +3") into the next paragraph. The range starts inside the chip at its very end (the " +3" text node, offset 3), so no chip character is selected: a normal explanation, not the source-link reason. The mirror: a drag that ends right before a chip (offset 0 of the chip's first text node): a normal explanation. A selection that really includes chip or tool-row characters plus answer words is explained from the words, with the chip or tool-row text left out (changed in Task 15c, which reverses Task 0b fix 2's refusal; see V12-H14); a selection wholly inside a chip or tool row keeps the V12-C2/C7 reason. **Passed live 2026-12-13** (the drag, done twice, and the mirror; words plus a visible chip explained with the chip left out). The tool-row variant (a drag starting just after a closed tool row's title) is **not reachable by mouse**: claude.ai does not let a selection start there (the drag selects nothing; one ending there snaps back to the text). It rests on its unit tests (`claudeSelectionEdge.test.ts`).
- V12-C10: highlight the action bar's timestamp ("2 minutes ago"): a one-sentence reason, not an explanation (new in Task 0b, intended). **Not reachable by mouse** (2026-12-13): claude.ai does not let a selection start on the action bar. It rests on its unit test.

**Task G: the Gemini app's 2026-12 layout (the Gemini app only, light and dark; reload the tab after the update):**
- V12-G1: highlight in an answer and click Explain: a correct explanation.
  - V12-G1a: Simplify: a simpler explanation of the same highlight.
  - V12-G1b: ask a follow-up: an answer to it.
- V12-G2: `__glossSearch('<a word from the chat>')` prints ranked chunks.
  - V12-G2a: `__glossHybrid('<a word from the chat>')` prints the three rankings.
  - V12-G2b: `__glossPrompt()` on a highlight: read the message numbers (the explained answer, its question one below it, the nearby messages just below that, excerpts in chat order with the right before/after labels).
- V12-G3: in a stopped answer ("You stopped this response"), highlight and Explain: it is explained.
  - V12-G3a: the popup's note says the answer was stopped.
  - V12-G3b: `__glossPrompt()` on it: the words "You stopped this response" are not in the prompt.
- V12-G4: press Redo on the last answer and wait for it to finish; then Explain in it: an explanation, and no "this chat changed earlier" note.
  - V12-G4a: edit your last question and wait; then Explain in the new answer: no reset note.
  - V12-G4b: the console shows no `the order of this Gemini app chat changed` warning after either.
  - V12-G4c: after the Redo, with the "2 / 2" version switcher showing: `__glossPrompt()` on a highlight in that answer has no switcher text in it (no "2 / 2", no `chevron_left` / `chevron_right`).
  - V12-G4d: with the debug toggle on, after the Redo: the V12-G10 debug line names nothing (the switcher is not captured; a line there names its part).
  - V12-G4e: if an answer ever fails ("Something went wrong"), note the status the console's `an answer has the status …` line shows. An unknown status that never changes leaves every turn below it refused (the B15 risk).
- V12-G5: with a popup open, switch chats in the sidebar: the popup closes.
  - V12-G5a: then highlight in the new chat and Explain, without a reload: it works.
  - V12-G5b: the console shows at most a `waiting for the page to show chat … per conversation` line during the switch, and no warning.
- V12-G6 (failed 2026-12-20, fixed in Task G3; reload the tab after the update): in a chat with source chips (site names after sentences) that you have just RELOADED: `__glossPrompt()` on a highlight in that answer: the `<message_being_explained>` section has no chip's site name after a sentence.
  - V12-G6a: highlight a chip itself: a one-sentence reason, not an explanation. **NOT APPLICABLE (2026-12-20):** a chip can't be selected on its own with a mouse (a drag on it clicks it and opens the source).
  - V12-G6b: the same report: the `<highlight>` section has no chip's site name, with a highlight that runs from the sentence before a chip into the next paragraph or list item.
  - V12-G6c: the same report: the `<paragraph>` section has no chip's site name.
  - V12-G6d: ask for something with sources, and when the answer has finished do NOT reload: `__glossPrompt()` on a highlight across a chip: no chip's site name in any section.
  - V12-G6e: click Explain on a highlight across a chip: an explanation, and the quote at the top of the popup has no chip's site name.
  - V12-G6f: with that popup open, scroll the chat a little: the popup follows its highlight.
  - V12-G6h: the same highlight (across a chip, over several lines): in `<highlight>` no two words are run together where the answer starts a new line.
  - V12-G6g: the text of an ordinary link in such an answer is still in `<message_being_explained>`.
- V12-G7: `__glossPrompt()` on an answer with math: each formula appears once, as `$…$` or `$$…$$`.
  - V12-G7a: on an answer with code: the code keeps its indentation, with no "Python" label or button names.
- V12-G8: F9 and F9a on the Gemini app (as written above).
  - V12-G8a: D11 on the Gemini app (as written above).
- V12-G9: scroll a long answer far off screen and back, then highlight in it and Explain: a correct explanation (its text was read although it was off screen).
- V12-G10: with the debug toggle on, reload a chat: the console shows no `rows or parts not fully read` line (a line there names a part to capture).
  - V12-G10a: with the debug toggle OFF, reload a chat: the console shows no `parts no captured layout shows` line (since Task G3 it is an ordinary info line, not a yellow warning; it is said once per chat, with the kinds of part; turn the toggle on to see where they sit, then capture that chat).
- V12-G11 (line breaks passed 2026-12-20, indentation fixed in Task G3): ask a question with several lines, including indented code (Shift+Enter between lines); when the answer is finished, `__glossPrompt()` on a highlight in that answer: the `<user_question>` section keeps the line breaks.
  - V12-G11a: the same section keeps the spaces at the start of the indented lines (`    total = a + b`).
  - V12-G11b: highlight two indented lines in the question itself, `__glossPrompt()`: the `<highlight>` section has both lines, each with its own spaces at the start.
  - V12-G11c: the same report: the `<paragraph>` section has the question's lines with their spaces.
  - V12-G11d: in a question with an empty line between two lines of code (not captured yet): the empty line is still there, once, in `<user_question>`. If not, capture that question (unformatted).
  - V12-G11e: copy the same lines (indented code, several lines) from an editor, PASTE them as a question and send it. When the answer is finished, `__glossPrompt()` on a highlight in that answer: the `<user_question>` section keeps the line breaks (a pasted question may be built differently from a typed one; not captured yet).
  - V12-G11f: the same pasted question: the indented lines keep the spaces at their start. If either fails, capture that question (unformatted).

**Highlight text and selections (Tasks 13–15c), reading `__glossPrompt()` or the debug log; the highlight, the popup quote, `<paragraph>` and the message are each their own place to look:**
- V12-H1: select from one paragraph into the next: one line per paragraph in the highlight.
  - V12-H1a: the same in the popup quote.
- V12-H2: select across two list items: one line per item, no blank line between.
- V12-H3: select from a paragraph into a code block: one line per block, code indentation kept.
- V12-H4: select two lines inside one code block: the browser's own text, indentation kept.
- V12-H5: select across cells of ONE table row, with no formula in it: the cleaned row, cells joined with " | ", no tabs.
  - V12-H5a: the same with a formula in the row: the formula once, as TeX, inside the row.
  - V12-H5b: `<paragraph>` for that selection is the whole row; a selection of the whole row sends no repeated `<paragraph>`.
  - V12-H5c: select inside one cell only: the browser's own text.
- V12-H6: select across two or more rows: one line per row with " | ".
- V12-H7: (C) explain near a table: `<message_being_explained>` holds the table, one row per line with " | ", header first.
- V12-H8: (C) in a long chat with a table, `__glossSearch('<a word only in the table>')` finds the table's chunk.
- V12-H9: (A, 2026-12 layout) an answer with ran code, "Show code" collapsed: `<message_being_explained>` has no "Show code", no ran code and no output.
  - V12-H9a: the same answer with "Show code" open: the message is identical.
  - V12-H9b: an ordinary code block in that answer is still in the message.
- V12-H10: (A) select from "Show code" into the next paragraph: an explanation (not the ran-code reason) of the paragraph's words only.
  - V12-H10a: the same in the popup quote.
  - V12-H10b: the mirror, from a paragraph into the ran block: an explanation of the paragraph's words only.
- V12-H11: (A) highlight wholly inside the ran code, or on "Python" / "Code output": the ran-code reason.
- V12-H12: drag from the end of an answer into the next question: no "You said:", "ChatGPT said:", time or button text in the highlight.
  - V12-H12a: the same in the popup quote.
- V12-H13: (G) drag from the interactive widget's captions or sliders into the text after it ("Where:"): an explanation of the readable words only, no widget live-part text.
- V12-H14: (C) drag from words before a source chip, across the chip, into the next words: an explanation, with the chip's text not in the highlight or the quote (changed in Task 15c).
- V12-H15: (A) a question's Expand arrow or copy button gives a reason worded for the question. **Not testable by hand** (2026-12-23: the buttons can't be selected alone, and a drag onto the arrow clicks it). Rests on tests.

**First run and leftovers:**
- V12-K1: key removed: the first-run card; nothing sent (no request in the service worker's Network panel).
- V12-K2: Get a free key opens Google AI Studio's key page.
- V12-L2: Japanese/Chinese IME: Escape while composing closes neither the box nor the popup.
- V12-L3: Space on Simplify does not scroll the page.
- V12-T9: (on a long thread) the "N earlier follow-ups left out" note appears (as the footer's short line).

---

## Self-review notes

- **Request coverage (2026-12-12):** item 1 → section 1, Task 8, P1, V12-P*; item 2 → section 2, Tasks 3 + 12, P2, V12-B*; item 3 → section 3, Task 11, V12-S*; item 4 → section 4, Task 10, P3, V12-F*; item 5 → section 5, Task 7, P4, V12-E*; item 6 → section 6, Task 13, V12-M*; item 7 → section 7, Tasks 1, 7, 14; first run → section 8, Task 7, V12-K*.
- **New work (2026-12-13):** 1 theme → section 9, Task 2, P5, V12-T*; 2 drag → section 10, Task 9, V12-D*; 3 follow-up box → section 11, Task 6, V12-U*; 4 restyle → section 12, Tasks 4–5, V12-V*; 5 mark → section 13, Task 3, V12-L1.
- **Spec picks with no new-work item, built anyway (each "My pick" is a requirement):** resize, keyboard move and snap back (Task 9); ⓘ context details, ↓ New pill, scrollbar/fade (Tasks 4–5); motion, focus, dialog role and live region (Task 5); the theme setting (Task 2). The spec's "later" options (Stop button, text size control) are not built.
- **Rules:** fixtures for chips (P2, Task 12); the signal rule (Global Constraints); golden test in every task; three sites × light/dark, plus narrow and sheet lines.
- **Phase 0 (2026-12-13):** D5 final (section 2), the theme rule corrected (section 9), a new bug (section 14, Task 0b), a new decision (D13). D13 answered (A). P6 (one of two files) and P3 (c) in, 2026-12-13: section 14 gained source chips, section 4 gained re-anchoring for the Gemini app's re-render. P1 narrow and `claude-tool-use.html` in later that day. P4 and P5 claude.ai light in too: Phase 0 complete.
