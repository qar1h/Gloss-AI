# v12 deferred minor findings (for the final whole-branch review to triage)

## Task 0b (review of 7312a33..4296131)
- M1: a selection that STARTS at/inside a chip or tool row is refused (readFocal decides on range.startContainer); likely trigger: a drag from blank space below a chip paragraph. CONFIRMED live 2026-12-13 (start in the chip's " +3" text node at offset 3, zero chip characters selected): being fixed as Task 0b fix 2 (zero-width overlaps), live line V12-C9. A selection that really includes chip characters at its start is still refused (unchanged).
- M2: getParagraphAround's new start-block branch (claude.ts:343-349) also changes v11 behaviour for any cross-row selection in the new layout; untested.
- M3: action-bar timestamp highlights now refused with a reason (unrequested; benign). On the live checklist as V12-C10.
- M4: EXCLUDED_REASONS keyed by entry name string; put a popupReason on each CLAUDE_EXCLUSIONS entry instead.
- M5: production guards for stub Ranges (formulaSelection.ts `!range.startContainer`, claude.ts:343).
- M6: mojibake "â€¦" in claudeToolUse.test.ts:4 and :11.
- M7: stale comment readFocal.ts:58 ("a selection that is all one formula").
- M8: accounting test's hard-coded FIXTURES list; select every fixtures/claude*.html with an AssistantMessage instead.
- M9: plain-answer pins are 16-char hashes (no text diff on failure).
- Note: claudeNewLayout.test.ts changed (the brief said unchanged) — the changed test pinned the refusal this task removes; reviewer accepted.
- Note: controller commit a2a5454 (geminiAppBlocks test skips *-chip.html) fixed 2 failures caused by the chip fixture committed in 3c408b4.
- Fix round 1 re-review (a2a5454..5381ced): ADDRESSED, no new breakage. Out of scope: fullyCovered is vacuously true for a formula with no glyph text (theoretical); words + whole formulas with no exclusion still sends raw text = item 6 (Task 13).
- Task 0b: complete (commits 7312a33..5381ced, review clean after fix round 1).

## Found in the Task 0b live run (2026-12-13)
- W1 (wording): the search helpers (__glossSearch / __glossHybrid coverage line) print "indexed 4 of ~4 messages in this chat — scroll through more of it to include it in search" even when every message is indexed. Drop the "scroll" hint when nothing is missing.

## Task 0b fix 2 (review of 4699c02..f0213c0)
- Critical, sent to fix round 1: the live start (" +3", 3) was still refused, because the chip ends in a hidden icon glyph (U+E015 in `[data-cds="Icon"]`, aria-hidden, opacity-0) that the strict count treated as a selected character; the "live case" test started at the icon node. Ruling: icon-component text (`[data-cds="Icon"]`) is not a character a user selects, so it doesn't count; whitespace and all other characters still count. Not widened to aria-hidden, because KaTeX glyphs are aria-hidden. Cost if wrong: a selection that starts before a visible icon could still be explained (the icon's text never reaches the highlight anyway, since excluded text is dropped).
- Deferred: M6 (outermostExcludedElementAt repeats exclusionAt's walk; an inline indexOf helper); M7 (__glossHybrid uses the unadjusted range, debug only).
- Fix round 2 ruling: `.sr-only` text (the tool row's screen-reader repeat of its title) also doesn't count, for the same reason; only in the zero-width count, never for reading or indexing. When a boundary moved, the highlight is cleaned from the ORIGINAL range (selectionWithoutExcluded drops the icon glyph, chip and sr-only text).
- Re-review of rounds 1–2 (f0213c0..53e9484): all findings ADDRESSED, no new Critical/Important. New minors, deferred:
  - the cleaned highlight joins blocks with "\n" where the browser gives "\n\n" (already true for any selection crossing a chip);
  - the cleaned highlight reads DOM text, so CSS-hidden answer text that is not an exclusion would get in (already true before);
  - a chip-edge drag whose visible part is exactly one formula gets its TeX via the fully-covered rule rather than formulaSelected (same text expected; no fixture check);
  - ICON / HIDDEN_TEXT use closest(), which could match above the excluded part (cannot misfire in practice).
- Task 0b fix 2: complete (commits 4699c02..53e9484, review clean after 2 fix rounds).

## Task 1, the session module (review of 65d496f..1ae8db2): approved, no Critical/Important
- Deviations accepted by the reviewer: `input.anchorRect` added (the popup opens at the last reported selection rect, as before); the conversation id is read at click time, in the same tick as the page (was after the settings await; an improvement); the debug "prompt sent" print comes after connect and is skipped when connect throws; `record` is guarded by try/catch (it now runs after the call started); `range`, `selectionText`, `now` unused yet (seams per the brief).
- M5 definition: "connected" = `startExplainCall` returned (connect() gave a port and the request was posted). A call that later fails at the Gemini API is still recorded.
- Minors, deferred:
  - T1-1: `flush()` in explainSession.test.ts is a fixed 20 microtask hops; negative assertions in "closing mid-prepare sends nothing" could pass vacuously if prepare grew more awaits (use vi.waitFor or a comment).
  - T1-2: sessions and a console.warn spy created inside tests are not cleaned up if an assertion fails first (route through harness / afterEach).
  - T1-3: index.ts discards the returned ExplainSession; close() has no production caller yet (later tasks need it).
  - T1-4: with debug on, "prompt sent to the Gemini API" now prints after the request is posted; mention in the live smoke.
- Task 1: complete (commits 65d496f..1ae8db2, review clean).

## Task 2, the theme (review of 6386342..d30abd7): approved, no Critical/Important
- Browser check run by the implementer in real Chrome 158: all 5 inputs within ±2; `hsl(none 0% 4.31373% / 0.05)` reads 20 vs 11 per channel from premultiplied 8-bit storage (harmless).
- Implementer deviations accepted: no focus ring yet (Task 5's); the error line uses --gl-text (no red); 1 px Border edge + box-sizing; text box/placeholder/links coloured from tokens; Explain button hover = color-mix(strong 85%, surface).
- Live: V12-T4 moved after Task 5 (default focus ring); new V12-T6 (Brave canvas farbling on Auto) and V12-T7 (errors are grey text until Task 4).
- Minors:
  - T2-1 (CARRIED INTO TASK 3, because Tasks 3–5 write CSS and the scan is the only "no accent colour" guard): the colour-literal scan misses `el.style.cssText = 'color: #f00; …'`, `border: 1px solid ${w} #ccc;`, a value continuing on the next line (`box-shadow:\n 0 0 4px #ccc;`), and a declaration after an inline comment. Harden it (flag every #hex token except in selector position / quoted '#id') and add these four as must-find cases. `{ fg: '#ccc' }` is reported twice (harmless).
  - T2-2: the background chain is read on every un-debounced selectionchange; stop at the first a === 1 layer and memoise parseCssColor by string.
  - T2-3: the walk stops at shadow-root boundaries; a transparent html/body with `color-scheme: dark` reads light. Not seen in P5; look only. Add a comment.
  - T2-4: storage.ts and options main.ts import ThemeSetting/resolveThemeSetting from @/content/ui/theme; they'd sit better beside Settings.
  - T2-5: color-mix is allowed by the scan; the hover colour is outside the table. Decide in Task 3 (it restyles the button).
  - T2-6: errors look like body text until Task 4 (V12-T7).
- Task 2: complete (commits 6386342..d30abd7, review clean).

## Task 3, mark + Explain button + hardened scan (review of 2b48b6f..e0b43a5): approved, no Critical/Important
- Visual check by the implementer (Playwright, scratch page with the real CSS and mark): 28 px (56 at 2x), 1 px outline, 16 px mark, token colours; forced-opposite combos clearly visible. The reviewer viewed the 200 % screenshot. Live V12-L1 and V12-T9 pending.
- Minors:
  - T3-1: remaining scan escapes (hex/named colours only; rgb() etc. are caught anywhere): a value continued over lines without a trailing comma; a quote inside a value (`url("…") #fff`); a `${…}` containing `}`. Name the multi-line limit in the declarationValue comment.
  - T3-2: scan false positive on prose `Word: <colour word>` in a quoted string (e.g. aria-label 'Close: red cross'). Fails loudly; Tasks 4–7 add user-visible strings, so watch for it.
  - T3-3: mark.test checks rect attributes one at a time, not per-rect sets; no stroke-width check.
  - T3-4: glossMark is not aria-hidden by default; Tasks 4 (header) and 7 (first-run card) must set aria-hidden + focusable=false, or move it into the mark. CARRY INTO TASK 4.
  - T3-5: button tests read CSS text, not computed size (linkedom); 28 px rests on the CSS + the Playwright check.
- Task 3: complete (commits 2b48b6f..e0b43a5, review clean).

## Question from the Task 2 live run: Explain button hidden after Escape + re-selecting the same words (ChatGPT)
- Not a deliberate rule. The button is shown only on a `selectionchange`; Escape (and the Explain click) hide it. If the selection is unchanged, nothing brings it back.
- Most likely cause (inferred from the code, not reproduced): Escape closed the popup but left the words selected; pressing inside an existing selection and dragging starts Chrome's drag-and-drop of the selected text instead of a new selection, so no `selectionchange` fires. Clicking elsewhere collapses the selection, and a new drag works.
- DECIDED 2026-12-14: build it in Task 5 (unit test + live line V12-V13). The fix: on `mouseup`/`keyup`, when there is a non-empty selection, the button is hidden and no popup is open, show the button again. A mouse press after Escape signals intent, so Escape still dismisses until the user acts.

## Task 4, popup structure + states 02–07 (review of e64b6b1..6b043bc): Needs fixes, pending the user's decision
- Important (design, user decision): the footer's short line shows only the FIRST note of orderNote; every later caveat sits behind ⓘ, and ⓘ looks the same whether it hides a caveat or only counts. On ChatGPT the page-load-long "this chat changed earlier … index was rebuilt" note comes first after any edit, so it masks per-click caveats on every later popup (retrieval switched off / detached, code partly on page, changed while preparing, index catching up, search warming up). The Gemini app: a conflict note masks the stopped-answer note. A page note also masks a search failure and "N earlier follow-ups left out". Also behind ⓘ only: question not loaded, question has no readable text, only N of M nearby messages, keyword-only, limited search, "of ~M" / older messages not loaded.
- Minors (to fix in the same round once decided): M2 the "full equals today's note" test is tautological (pin literal strings); M3 `.popup-context-full` has no max-height and can starve the thread in a short popup; M6 the caret can land inside a sanitised <svg>/<math> (add to NO_CARET_INSIDE).
- Minors deferred: M4 CSS ellipsis can cut a long note's consequence; M5 the hover-only thin scrollbar is arguably Task 5's (Task 5 should know it exists); M7 the disabled Simplify pill is hard to see in light mode (Task 5 accessibility pass). Implementer deviations accepted: beginRegenerate takes the badge text; ⓘ disabled (not hidden) when nothing more; a failed search counts as a note; two helpers moved out of report.ts byte-identically.
- 2026-12-14, the user decided: this click's warnings first, page-wide "changed earlier" note last, "+N more" next to ⓘ; question not loaded / empty promoted to warnings; shortfall, keyword-only/limited, "of ~M" stay behind ⓘ; M2, M3, M6 fixed. Fix 1 = de762bb.
- Fresh review of fix 1 (f780e0c..de762bb): all items met except "+N more" placed at the far end of the line and not clickable (Important) → fix round 2: beside ⓘ, toggles the same full text. Minors deferred: the pageWideNote adapter/assemble tests never failed first (the Gemini app toBeUndefined case passes with no field); M3 caps the opened text but does not guarantee the thread room at the 160 px popup minimum (belongs to Task 8 / T3); footerLine.test imports the adapter modules for constants (test only); an unreadable ChatGPT snapshot skips counting the failed search (probably unreachable).
- Fix 2 (e1720b2): "+N more" is a span inside the ⓘ button after its icon; clicking it toggles the same full text; the button's name/tooltip is now "Show full context" / "Show full context (N more warning(s))" (was "What this explanation was based on"). Re-review: ADDRESSED, approved. New minors: `.popup-info` lacks `font: inherit` (button default font; likely invisible); the hover pill has 0 px left / 6 px right padding when "+N more" shows (Task 5 look pass); `:has()` needs Chrome 105+ (fine); the name still says "Show full context" while open (aria-expanded carries the state).
- Task 4: complete (commits e64b6b1..e1720b2, review clean after 2 fix rounds). Live V12-V1–V7 (+ V6a/V6b) pending; V12-V3's "Ask a follow-up" half waits for Task 6; V12-L1's header part now checkable.

## Workflow change (user, 2026-12-14)
- Remaining tasks run in batches: A = Tasks 5, 6, 7; B = 8, 9, 10, 11; C = 12, 13, 14; then 15 and 16 as planned. Within a batch: back to back, fresh implementer + fresh reviewer per task, full tests + golden after every task, one commit per task; stop only for a decision that genuinely needs the user. One report per batch with a combined live-check list.

## Task 5, motion/scrolling/accessibility + Escape re-show (review of bc9d281..dbcf57f): Needs fixes → fix round 1
- Accepted: `dragend` added to the re-show events (a press-drag of selected text ends in dragend, not mouseup); reduce-motion = placeholder lines still, no shimmer, caret steady (the spec and V12-V10; ruling 9's parenthetical was wrong); the thread's focus ring drawn inside; fades hide while the thread has focus; live region aria-busy while streaming.
- Important → fix 1: setBusy(false) before the final render in markDone/showError/failRegenerate/failFollowUp. Minor 3 → fix 1: giveFocusBack falls back to blur when the old element is connected but no longer focusable.
- Minors deferred:
  - T5-1: a click on Explain refused with no reason now brings the button straight back (mouseup re-show); no feedback either way.
  - T5-2: a user scroll can be overwritten when a chunk lands in the same frame (unpin on wheel/touchmove/scroll keys as an intent signal).
  - T5-4: an outside click when focus was inside the popup gives the page element focus first, then the click target: one spurious focus event on the site's composer (note on V12-V12).
  - T5-5: the bottom-fade test comment describes setComposer, which the test doesn't call.
- Fix 1 (64dff6c) re-review: ADDRESSED, approved. The implementer also set busy before the first change in open/beginFollowUp/beginRegenerate (quieter: the follow-up's own question and "Thinking…" are no longer announced; the answer still is). New minors: T5-6 failRegenerate clears busy before restoring the old answer, so the whole old answer is re-read before "Couldn't simplify"; T5-7 close() clears busy mid-stream during the 100 ms fade (speculative partial read-out if Chromium replays held events).
- Task 5: complete (commits bc9d281..64dff6c, review clean after fix round 1).

## Task 6, follow-up box hidden until asked (review of 819791b..5e084ac): approved
- Accepted: setComposer takes the ThreadState (popup holds boxOpened/sentAny); "empty" = blank after trim, the arrow faded by being disabled; Simplify closes an EMPTY open box as a click elsewhere (row 4; a draft is untouched); field-sizing (Chrome 123+) with a graceful one-line scrolling fallback.
- Controller ruling (Review Focus 4 + ruling 1), sent as fix round 1: the Send arrow counts as part of the box for Escape; a failed question is restored when the box is only spaces; sticky is cleared when a blank, never-sent box is closed; the session-test fake tracks sentAny. Cost if wrong: an Escape on the arrow with a draft no longer closes the popup (by design: the draft is kept, as in the box itself).
- Fix 1 (1147a47) re-review: all ADDRESSED, approved. New minor T6-1 (pre-existing since v10, CARRY INTO TASK 14): after a mouse send, focus stays on the Send arrow, which beginFollowUp disables; Chrome may move focus to <body>, so the next keys go to the page.
- Task 6: complete (commits 819791b..1147a47, review clean after fix round 1).

## Task 7, errors / banners / first run / Open settings (review of 3699cb5..c622add): approved
- The implementer was interrupted by a usage limit mid-task and resumed from uncommitted work; the reviewer checked for half-finished paths: none.
- Accepted picks: no-text sentence "The Gemini API sent back an empty answer." (Try again); 504 = timeout, other 5xx = server; a "Failed to fetch" TypeError = offline even when navigator.onLine is true; banner inside the polite live region (no role=alert); `quotaScope` on explain-error; `beginRetry()`; M2 unreachable through the UI (box hidden while loading), covered as "Try again keeps the box".
- Fix round 1 (minors 1–3): the background acknowledges gloss-open-options (no false "could not open the settings" warning); any failure while the extension is dead maps to extension-updated; the offline rule applies only to the network call.
- For the user (batch report): a per-day 429 is still retried 4 times (~15–19 s) and its banner offers Try again; a local prepare failure reads "Something went wrong calling the Gemini API…"; unreadable-selection reasons are now grey warning banners; "Get a free key" is weight 500 (picture: regular).
- Fix 1 (075056c) re-review: all three ADDRESSED, approved. New nit: in handleOpenOptions, if sendResponse itself threw inside `.then`, the `.catch` would log and answer a second time (theoretical; Chrome's sendResponse does not throw on a closed channel). Separate list (untouched code): the "Failed to fetch" / "network error" message rule in classifyThrown still applies outside the network call, so a local TypeError with that exact message would say "Couldn't reach the Gemini API" (rare, pre-existing line).
- Task 7: complete (commits 3699cb5..075056c, review clean after fix round 1). Controller check: 1061 tests / 63 files, compile clean, build check OK, golden untouched, built manifest has options_ui.open_in_tab = true.
- Batch A (Tasks 5, 6, 7) complete; report given to the user 2026-12-14.

## Batch A decisions (user, 2026-12-14): fold into the Batch A fix round AFTER the live results (do not build before)
- "Reading the chat…" replaced by the counts while waiting for the Gemini API: keep as is.
- Quota, two kinds (the classifier already sets `quotaScope` from Google's quota id):
  - Per-day (`quotaScope: 'day'`): the banner at once, NO retries in `gemini.ts` (stop on the first 429 that names a per-day quota), NO Try again. The sentence says it is the daily limit and that it resets tomorrow.
  - Per-minute (`'minute'`): unchanged (the current retries and Try again).
  - Ruling (controller, to confirm in the report): a 429 that names neither (`null`) keeps today's behaviour (retries, Try again, the "unnamed" sentence), because it may be per-minute. Cost if wrong: an unnamed daily limit still waits ~15–19 s before its banner.
- A local failure before any call (`prepare`, the settings read): the sentence becomes "Something went wrong while preparing the explanation." Failures of the call itself keep their kinds' sentences.
- "Can't explain this" reasons (a tool step, a source link, thinking text, cards, …; `explainBlockedReason` / `whyNotExplainable`): the INFO style (the ⓘ icon, normal-weight text), not the warning banner. Real failures keep the warning banner.
- "Get a free key" at weight 500: keep.

## Batch A fix round (review of 469f6f5..5cd189b, then fix round 2 5cd189b..a8d25ad): approved
- Items 1–7 built (truncation, Explain button under its popup, Open settings, a new answer starts at its top, two 429 kinds, "preparing" failures, info-style refusals). Item 1: candidates a–e all real, each with a test that failed first; also SSE events separated by CRLF were never split while streaming (parsed only at the body's end), and the old "could not parse" warning printed the raw data line (answer text): now only its length.
- Review: I1 (Important) — controller ruling 4 left no Try again on a cut Simplify / follow-up, against the user's words ("with Try again"). Fixed in round 2 (53ca61d): Try again by the item for every retry kind; Simplify re-presses at the same level, a follow-up re-asks the same question (box cleared only if unchanged). M1, M3, M5, M6 fixed in round 2. Re-review: all addressed, approved.
- Implementer rulings kept: any unparsable event makes the stream cut-short even if STOP came later; a non-STOP reason with no text is cut-short (was unknown); `prepare-failed` is its own kind; a fresh Explain's partial text is replaced by the banner (existing path); while a popup is open only a selectionchange reporting the SAME words is blocked (different words still show the button, v10 behaviour); the browser's own clamp scroll after a shortening Simplify counts as the popup's.
- Deferred minors: M2 (noteOwnPosition on every chunk can mask the reader's scroll to the bottom for one event; narrower: only on shrink), M4 (index.ts selectionchange wiring untested — the existing index.ts harness gap; the live cause of item 2 still inferred, X2b settles it), N1 (openStream does not reset the last HTTP status before a retry's fetch: a 429 then a thrown fetch logs "HTTP 429" instead of "no HTTP response"; console only).
- Side effect outside the repo: the implementer installed Playwright's own Chromium into %LOCALAPPDATA%\ms-playwright to reproduce Open settings with the built extension (branded Chrome ignores --load-extension). Not a project dependency.
- Batch A fix round: complete (commits 469f6f5..a8d25ad, review clean after fix round 2). Controller check: 1135 tests / 64 files, compile clean, build check OK, golden untouched, permissions storage + offscreen only.

## Batch B step 0 (the four Batch A fix-round live findings; review of d723f58..b0afe1f, fix 1 39a54c2): approved
- Built: (1) the Escape re-show is blocked only for the open popup's own words; (2) a failure banner is scrolled whole into view, clear of the fades (top, above-answer, thread-end); (3) a cancel's stream-end line says "cancelled by the reader", at info; (4) `cleanApiKey` (src/options/apiKey.ts): whitespace anywhere, zero-width/NBSP, one pair of wrapping quotes/backticks, an all-capitals `NAME=` prefix and a leading `export`; used when saving, when a call reads the key, and by the first-run check; options-page notes "Removed spaces or hidden characters…" and a shape NOTE (AIza + 35), never blocking.
- Fix 1 (39a54c2): the regex's invisible characters written as \u escapes (verified by a code-point scan); `export NAME=` handled.
- Accepted / deferred minors: B0-3 the one "Removed spaces or hidden characters" note also shows when only quotes or a NAME= prefix were removed (wording slightly off); B0-4 the early re-show reads selection geometry on every mouseup/keyup/dragend while text is selected; B0-5 commit d85fa53's subject starts with a byte-order mark (cosmetic, no amend); not covered: a quote around the whole shell line, Windows `set NAME=` / `$env:NAME=` forms (saved as pasted, the shape note shows). Not verifiable from the diff: whether a keyup typed in the popup's own text box stays blocked in a real browser (V12-Z1 does not list it).
- Batch B step 0: complete (commits d723f58..39a54c2, review clean after fix round 1). Controller check: 1170 tests at b0afe1f; 1172 at 39a54c2 (implementer), compile clean, build check OK, golden untouched.

## Task 8, placement (review of 398ba41..35a4f0b, fix 1 b7a1e48): approved
- Built: `placePopup` (side / below / above / sheet / overlay) with the plan's constants, MIN_THREAD_HEIGHT 80, client size, click-time anchor (`anchorRects.ts`, a copy of the range), the message rect from the adapter's existing element; chrome measured at open (box hidden); placed again on window and visualViewport resize, once per frame, through one gate-able `placeAgain('viewport' | 'chrome')`; Task 4 M3 (full context capped so the thread keeps 80 px); V12-P9 zoom re-place. Live lines V12-P10, P11 added.
- Implementer rulings kept: widths rounded to whole px (635 → 445, the plan said 444.5); when the chrome grows and the thread would drop under 80 px the popup is placed again (can jump below → above; V12-P10); the 60 % / 40 % caps yield to header + footer + 80 (short windows: taller than 60 %). The Explain button's own resize/zoom re-place is Task 12's (V12-B6), not built here (the controller's brief wrongly said Task 3 had built it).
- Fix 1 (b7a1e48): chrome measured with offsetHeight, not the open animation's scaled rect (M1); a comment typo (M4). Re-review: approved.
- For the user (live): M2 "beside the answer" can land inside the chat column for a narrow message element (a user bubble on ChatGPT / the Gemini app), and on the left it can cover the sidebar or claude.ai's artifact panel; possible rule: assistant messages only (V12-P1). M3 the sheet's 40 % is a maximum, sitting 8 px off its edge (V12-P3).
- Carried into Task 10: M5 after the site partly re-renders the paragraph, the re-read range can describe a different span; harden before scroll following. Also: a resize while the highlight is off screen places for the off-screen highlight (Task 10 must gate `placeAgain('viewport')`); pinch zoom against the visual viewport not handled.
- Task 8: complete (commits 398ba41..b7a1e48, review clean after fix round 1).

## Task 9, drag / keyboard move / snap back / resize + the remembered size (review of de7d723..bee4868, fix 1 75938d4): approved
- Built (650ff32): drag by the header (6-dot grip, 4 px threshold, a press on a header button never drags, pointer capture, page selection untouched), clamped 8 px inside the window, moved = stays put / kept (conflict 11), double-click or Enter/Space on the grip snaps back, arrows move 16 px, corner resize, no grip/drag/resize on the sheet. `isMoved()`, `onMoved()`, `snapBack()` on PopupHandle for Task 10.
- Fix round 0 (9315d89): the controller's first ruling (a resize counts as moved) contradicted conflict 12; corrected: a resize alone is neither moved nor kept.
- The user's change to decision 12 (2026-12-19), built in bee4868: the corner size is remembered in `local:popupSize` (new item; no existing key changed), saved on pointerup only; width exact, height a maximum; clamped per open without overwriting; the sheet ignores it; double-click the corner or the options page's "Reset popup size" clears it. Live lines V12-D11–D13 (the user's), the implementer's old D11/D12 renumbered D14/D15, D11a–c added.
- Review: I1 (Important) — widening a short popup saved its short content height as the ceiling for every later popup. Controller ruling (fix round 1, 75938d4): only an axis dragged ≥ 4 px is remembered; the other keeps the saved value, else the default; nothing saved if neither moved. M1: the controller's earlier "keep the exact box until the next re-place" ruling reversed per the user's words: on release the dragged height becomes the max height at once. M2–M7 fixed. Re-review: approved.
- Implementer rulings kept: a corner double-click within 600 ms after a resize ends is ignored (Chrome counts the release click); the below/above choice uses the normal minimum (chrome + 80), not the remembered height; the options status line "Popup size reset."; resetting a moved popup keeps its place.
- For the user (Batch B report): M9 — with nothing saved yet, a width-only first drag stores the current window's default height (min(60 %, 560)); made in a short window it caps later popups low. One-line alternative: use 560 as the base.
- Deferred: M8 a resize ended by pointercancel is not saved (the user said pointerup); M10 the undragged axis comes from this popup's copy, so a width-only resize can undo, for that axis, a reset made in another tab while this popup was open (fix: read the tab's current value at pointerup).
- The user's own uncommitted edit to the spec ("Resizing and the remembered size") left untouched.
- Task 9: complete (commits de7d723..75938d4, review clean after fix rounds 0 and 1). Controller check: 1263 tests / 68 files, compile clean, build check OK, golden untouched.

## Task 10, follow on scroll (review of e6ce1d7..5e270d1, fix 1 c2b2385, fix 2 b3f4fd3): approved
- Built (5e270d1): `followAnchor` (fresh follows / closes off screen; kept follows / docks; moved stays; sheet docked), a text anchor saved at click time and re-found by message id + text at its offset or its single occurrence (`anchor.ts`), one capture scroll listener on document (rAF, host-filtered, removed on close), resize/zoom routed through the same table (Task 8's open item). Step 1 browser check recorded in the plan: a document capture listener hears inner and late scrollers, not the popup's shadow scroll; rAF from the scroll event runs the same frame.
- Review I1 (Important): a failed re-anchor ran every scroll frame (plan: once per re-render), each a getAllMessages() (TurnSequence.observe on ChatGPT / the Gemini app; not a decision-11 break: the same observation the tracker and indexer make). Fixed: REANCHOR_RETRY_MS 250 throttle. M2 (controller ruling): a kept popup with an unfindable highlight docks (edge last seen going off, else the nearer edge), replacing "stays where it is". M3, M4, M5, M7 fixed. Fix 2: N1 a trailing retry 250 ms after a failure, so a docked kept popup returns without another scroll (V12-F9a).
- For the user (Batch B report): M1 `everMoved` — a popup once moved stays kept after a snap back (ignores outside clicks and page Escapes for the rest of its life); fixes a snap back with the highlight off screen closing it at once.
- Deferred: M6 re-finding by message id + a single text match can land on another message after a renumbering / regenerate / switch (placement only); M8 no test of the index.ts wiring; N2 a press never ends if pointer capture fails and the release lands outside (unlikely in Chrome); N3 while the highlight stays lost, the trailing retry re-arms itself, so a kept popup calls getAllMessages() 4×/s for as long as it is open (fix: don't re-arm from the timer's own failure, or back off and stop).
- Task 10: complete (commits e6ce1d7..b3f4fd3, review clean after fix rounds 1 and 2). Controller check: 1320 tests / 70 files, compile clean, build check OK, golden untouched.

## Task 11, close on chat switch (review of 9147587..d8f8ef4, fix 1 6adeac5): approved
- Built: pure `isChatSwitch` (a different non-null id; null never; a click with a null id never), a shared `watchChatSwitch` 500 ms poll running only while a popup is open, used by the session and (fix 1, M1) the refusal reason popup (`reasonPopup.ts`); a switch closes through the normal path (call cancelled) and logs one info line with no ids or text; a throwing read is null for that tick, warned once. Fix 1 also: the poll stops itself before the handler and the session's finish() runs before popup.close() (M2); a second session stops the first's poll (M3).
- Deferred: M3 no explicit moved-popup session test (the close path never reads isMoved(); V12-S3 live); M4 the poll adds a ChatGPT chooseRoot call every 500 ms, and the `chat ?? urlChat` fallback could in theory read as a false switch in a brand-new chat whose URL just gained its real id (V12-S4). Not verifiable from the diff: each adapter's id changing promptly on a sidebar switch; the poll after an extension reload under an open tab.
- Task 11: complete (commits 9147587..6adeac5, review clean after fix round 1). Controller check: 1337 tests / 72 files, compile clean, build check OK, golden untouched.
- Batch B (step 0, Tasks 8, 9, 10, 11) complete; report given to the user 2026-12-19.

## Batch B live results (2026-12-19) and the user's answers
- Passed live: step 0 (Z1–Z4), placement P2–P11, drag/resize D1–D15 (D11a not run), follow F1–F3, F5–F8 (F8 kept), F10–F12, chat switch S1–S4, B1/B2 on ChatGPT and claude.ai. Not run: F4, F8 (fresh), D11a. Chrome will not make a window narrower than 533 px, so the sheet needs zoom to reach.
- Answer 1: once moved, always kept (`everMoved`) stays.
- Answer 2: a width-only first resize with nothing saved saves height 560 (fitted to the window each open). Controller ruling, same reason: a height-only first resize saves width 420 (POPUP_WIDTH), since the user wants a saved width to win over the narrow 70 %. Task G2.
- Answer 3 (from P1, failed live): "beside the answer" landed on the LEFT over ChatGPT's sidebar (1536 px window, answer column ending near 1322 px). Now: the right side of an assistant answer only, else below/above. Task G2.
- Answer 4: the sheet's 40 % is fine.
- Nits for G2: the footer context line cut to "Whole ch…" at 280 px; with a saved height, below was chosen with 90 px of thread while above had about 400 px free.
- BLOCKER: the Gemini app has a new page layout (`div[data-chat-scrollport]` > `article` > `section[data-test-id="user-query"|"model-response"]`, `data-turn-status`, `[data-model-response-turn-id]`; no chat id on the page), and every Explain there is refused. Task G: captures requested from the user (`docs/superpowers/v12-gemini-layout-capture.md`); no selector is written before them. Batch C waits until the Gemini app passes live.

## Task G2, placement fixes from the Batch B live run (review of 1546aee..5257e6c, fix 1 8a3aefc): approved
- Built: beside = the right side of an assistant answer only, on every re-place (`besideElement`, anchorRects.ts); a width-only first resize with nothing saved saves height 560, a height-only one width 420 (controller ruling); the footer context line wraps to two lines (all widths, M7); with a saved size, below only if it holds the whole saved height, else the side with more room (keep still wins; no change without a saved size). Live lines V12-P1 (rewritten), P1a, P12, P13, D11d, D11e.
- Review I1 (Important): a footer line growing to two lines after open never re-measured the chrome. Fixed: setFooterLine ends with fitChrome(). M1–M4 fixed. M5 accepted (the two release jumps follow from the user's saved values; live line D11e). M6 (nit B goes by the saved height, not the answer's length, so with 560 saved a short answer low on the screen opens above) and M7 told to the user.
- Re-review: approved. Out of scope, unchanged from before: a chrome re-place is not deferred during a gesture; `place()` on the chrome path passes no `keep` side.
- Task G2: complete (commits 1546aee..8a3aefc, review clean after fix round 1).

## Task G, the Gemini app's 2026-12 layout (review of 8a3aefc..f6416cf, fix 1 9138cc8): approved
- Built (f6416cf): the adapter picks the layout per page (old one kept, cheap): `[data-chat-scrollport]` > `article` > `section[data-test-id]`, a turn = a question section + the answer section after it, identity the answer id (`[data-model-response-turn-id]`); finished = `data-turn-status="settled"` AND the answer id (anything else refused as still being written); the chat-id guard reads one `jslog` carrier per answer (base64 `c_<chat>`, found by the controller; the capture's plain-text search missed it) and waits during the ~186 ms when a switch shows the old article under the new address; text by textContent only (content-visibility: auto); stream chunks joined exactly (a "no words lost" test); named exclusions: the stop divider (drives the stopped note only), citation chips, anything beside the answer body other than the action bar (new: there a thinking panel or the version switcher would most likely sit); a table-cell highlight gets its row. Live lines V12-G1–G11a. Task 12's step 1 names the new chip portal and fixture; chip avoidance stays in Task 12 (controller ruling).
- Review: spec ✅, approved, no Critical or Important. Fix round 1 (9138cc8): M3 the blocked-reason log filters the status value; M4(a) unfamiliar parts and text beside the body logged once per chat per page load without the debug toggle (structure only); M4(b) a tripwire for text under aria-hidden or an unusual role, 2026-12 sections only (the old fixtures hold real question text under aria-hidden and code under role="text"); live lines G4c–e, G10a, G11, G11a. Re-review: approved. Its Minor A (the report ran unguarded inside the read) fixed by the controller with a try/catch.
- Deferred: M1 a multi-line question is read as one line (no capture shows how it is built; live line G11, capture if it fails); M2 `isStreaming` re-reads the whole chat per call (the indexer pass grows with the square of the chat length, as `isMessageCurrent` already did); M5 a section with another `data-test-id` is neither read nor reported (as in the old layout); M7 with more than one scroll area the adapter watches the first while it waits (every capture has one); re-review Minor B, one report per chat per page load, so a harmless first report masks a later one unless the debug toggle is on.
- Open items (not captured in the new layout): thinking panel, generated image, code the model ran, attachment, the version switcher, a multi-line question, an answer section before its id arrives, the chip at other sizes and themes. Unknown plain blocks INSIDE the answer body are still read.
- The committed tests read the untracked 2026-12 fixtures: the suite fails in a clean checkout until the user decides on tracking (the sources fixture names Delhi and India about 18 times, in public news results).
- Task G: complete (commits 8a3aefc..9138cc8 + the controller's try/catch, review clean after fix round 1). Controller check: 1428 tests / 74 files, compile clean, build check OK, golden untouched, permissions storage + offscreen.

## Task G and G2 live results (2026-12-20)
- Passed: G1–G1b, G2–G2b, G3, G4–G4d, G5, G7, G8 (F9), G9, G10/G10a, D11, D11a, D11d, P1, P1a, P12, B1/B2 on all three sites. Not applicable: F9a (the Gemini app no longer redraws old answers), G6a (a chip can't be selected alone with a mouse: a drag on it clicks it). Not run: D11e, F4, F8 (fresh).
- Failed: G6 (citation chip text in the message and the highlight), G11 (leading spaces of question lines trimmed), P13 partial (the context line still cut at 280 px; the popup's bottom slid over the highlight it sat above). Task G3.
- The user confirmed: the five 2026-12 fixtures tracked as they are, both capture documents committed (done in 836ba4c).
- For Task 12: on the Gemini app the Explain button now sits edge to edge with the "Ask Gemini" chip (they touch).
- Noted: the Gemini app completes a stopped answer on its server and drops the divider after a reload, so the stopped note then rightly disappears.
- Deferred: the console report's "WARNING: page note…" line is logged at the ordinary level, not as a warning.

## Task G3, the G6 / G11 / P13 live failures (review of 836ba4c..ecf5382, fix 1 dce4f14 + 70ef37b, fix 2 9dda277): approved
- G6, cause proven live by the user: after a reload the Gemini app drops every `data-stream-*` attribute, and the chip rule needed `[data-stream-block="inline_citations"]`; separately, the highlight was raw selection text that no exclusion touched. Now a chip is `span[data-hide-from-message-actions]` with a direct child button, and the highlight, quote and queries leave it out. Tested on the streamed and the reloaded fixture (`gemini-app-2026-12-sources-reloaded.html`). The once-per-chat note about unfamiliar parts logs at info level.
- G11: a question's leading spaces are kept to the prompt (2026-12 layout only; `CHUNKER_VERSION` unchanged). Fixture `gemini-app-2026-12-multiline-question.html`.
- P13: below 420 px the context line has its own row; a popup above its highlight stays pinned by its bottom edge after a resize; the line is capped and scrolls where there is no room.
- Review findings, all fixed: I1 the taller footer pushed the popup onto its highlight in short windows; I2 words glued at `<br>` and in two-paragraph table cells in a cleaned highlight; M1 a shortened popup jumped below; M3 a comment; R1 an overlay still grew for the long line; R2 the scrolling line had no accessible name. Final sweep against 836ba4c: 0 of 472,080 checks newly cover the highlight (reviewer's own: 0 of 159,040).
- Lesson: a fixture saved right after streaming is not the page the reader sees after a reload. For a new layout, capture the same chat both ways.
- Open items: the unknown-`data-stream-block` tripwire can't fire on a reloaded page; a pasted multi-line question and an empty line in a question are not captured (live lines G11d-f); `<br>` inside a code block is dropped by the message and paragraph readers (not seen in a capture); claude.ai's quote in the popup can still show its own chip names; at 420 px the longest context lines are cut after two lines (full text behind ⓘ); below about 600 px of window height a popup often sits over its highlight, as before.
- Task G3: complete (commits 836ba4c..9dda277, review clean after fix rounds 1 and 2). Controller check: 1517 tests / 75 files, compile clean, build check OK, golden untouched, permissions storage + offscreen.

## G3 live re-test (2026-12-21) and Batch C start
- Passed live on the Gemini app: G6, G6b, G6c, G6e, G6f, G6g, G6h (reloaded sources chat); G11, G11a-G11f (typed and pasted; the Gemini app stores an empty line as a `<p>` holding one space, read correctly; also after a reload); P13-P13j. Not run: G6d (the Gemini app would not run a web search, so no fresh chips). The Gemini app passes live.
- The user's note: with the popup above its highlight, dragging the corner UP to shorten it keeps the top edge fixed, so the bottom moves away from the highlight (162 px seen). It never covers anything. Controller ruling: folded into Task 14 if cheap (keep the bottom edge anchored while the popup is above), else deferred.
- The user's addition to Batch C: claude.ai's source-chip names in the popup quote, fixed the same way as G6. Controller ruling: folded into Task 13, which already works on the highlight text path (selection text with formulas and excluded parts).
- T6-1 (focus after a mouse send) is carried into Task 14 as planned.

## Task 12, the Explain button vs chips (review of d64ee1e..6e58d2e; fixes a39365b, 3b41c06, 55c2137, 099b43b): approved
- Built (6e58d2e): `getSelectionChipRects` on all three sites from the P2 fixtures and, on the Gemini app, the 2026-12 portal chip (each step a direct child, so popovers, menus and tooltips can't match; the portal wrappers come from the Task G probe record, the fixture holds only the toolbar); pure `placeExplainButton` (the spec's four spots, a 4 px chip gap); a body MutationObserver re-placing at most once per frame while the button shows; the button follows the selection on scroll, zoom and resize and hides while it is off screen (D13 A). Escape now hides the button fully; a new press-drag shows it again.
- Beyond the spec, for the user to confirm (written in the plan's section 2): when the four spots are blocked, spots beside the chip; with no chip, a selection near the bottom gets the button above it; the button stays inside the visible part of the chat's scroll box(es) (`scrollClip.ts`: every real vertical scroller, overflow-y auto/scroll AND more than 1 px of range, plus the window when it scrolls by more than the button's height) and hides when its words go under the site's header or composer; the button is never on, or within 6 px of, any selected line: where no spot is left it hides (a selection taller than what shows, a chip blocking the last spots at the bottom edge); a spot beside the end of the last line for a long drag ending near the bottom.
- Fix rounds: 1 (M1 watchers stop when the words are removed; M2 the scroll-box hide; M3 plan sentences), 2 (I1 a sideways-only code block taken for the scroller at non-100 % scales; M5 all scrollers; M6 the last resort inside the band), 3 (I2 a max-height code box on a window-scrolled page put the button on the words; M7 the never-on-the-words invariant), 4 (M8 the long-drag hide; M9 a page a few px taller than the window). Round 4 was written by the implementer and committed by the controller after a usage limit stopped it; its Chromium check was done by the re-reviewer (Sonnet): identical at device scales 0.9-1.75.
- Deferred: M4 the 2026-12 chip's wrapper path is rebuilt in the test from the probe record (live line V12-B4b; save the chip with its parents at the next capture); M10 a multi-line selection whose last line ends within about 27 px of the chat box bottom, with the line above overlapping sideways, still hides the button (was about 34 px); a header laid over the scroller is not caught; the popup's own "off screen" rule (Task 10) has the same header/composer gap and could reuse `scrollClip.ts`; a site swapping its scroller during one selection falls back to the window check; the chip gap was not checked in Chromium (no chips in the harness; unit-tested).
- Task 12: complete (commits d64ee1e..099b43b, review clean after fix rounds 1-4). Controller check: 1632 tests / 78 files, compile clean, build check OK, golden untouched.

## Task 13 (item 6, D12 A; claude.ai quote; Batch C): approved (2026-12-22)

- Commits 1b8a2c7, fix round 1 137ab30. Implementer and reviewer on Sonnet (the Opus weekly limit was reached during Task 12).
- Delivered: words plus whole formulas send each whole formula as its TeX (`highlightWithFormulas`, all three sites, both Gemini app layouts); claude.ai's popup quote no longer shows source-chip names (the user's Batch C addition, same rule as G6); ChatGPT's highlight and quote drop citation pills.
- Beyond the global constraint, to tell the user: on ChatGPT the `<highlight>` itself (not only the quote) now drops pill text.
- Review round 0, Important (fixed in round 1): on ChatGPT a selection touching a pill or a whole formula was flattened to one line (387/387 pill, 997/1010 formula selections lost paragraph breaks, list structure and code indentation). Round 1 keeps one line per block and code whitespace verbatim (`verbatim` option). Re-review in Chromium: 0 selections differ in more than blank-line count; code indentation kept; claude.ai and the Gemini app unchanged.
- Minor, deferred:
  - On claude.ai and the Gemini app, a partly covered formula sends its glyphs only (D12 A says raw text; this is the G3 behaviour).
  - A selection wholly inside a pill still sends the pill text (not new).
  - `__glossHybrid` now uses the cleaned text.
  - A long comment line in `claude.ts`.
  - The cleaned text puts one newline between blocks where a live selection has a blank line (structure equal otherwise).
  - Whitespace-only code lines are kept as empty lines on ChatGPT (harmless).
- Live: V12-M1 to V12-M6 (M6 with a code selection confirms ChatGPT indentation on the real site; the fixtures' code was pretty-printed).

## Task 14 (v10 leftovers M1, M8; T6-1; the user's resize note; Batch C): approved (2026-12-22)

- Commit d204887 (plus a comment correction in `resizeTo`, with this note). Implementer and reviewer on Sonnet. Review: spec and quality approved, no Critical or Important findings.
- Delivered: an IME Escape (isComposing / keyCode 229) never closes the popup or the box (M1); one keydown and one keyup listener on the popup root keep Space, Enter and Escape on the popup's buttons, grip and corner from the page (M8); Escape on a popup button still closes the popup (section 11's box rules and the sticky rule unchanged); after a send, focus goes to the box (T6-1).
- **The user's resize note was built** (cheap: inside the resize move handler). An unmoved popup above its highlight, made shorter, keeps its bottom edge; its top comes down. Below, beside, moved and growing: unchanged. Remembered-size logic untouched. Two P13 tests changed their expected bottom (166/208 px to 116 px), intent kept.
- **Deviation from the spec to confirm live:** the spec says the box follows the pointer exactly while the corner is dragged; while shortening above, the corner now drifts from the pointer (the bottom stays). The user's note asked for this. If it feels wrong, the alternative is to follow the pointer while dragging and slide the popup back down to its highlight on release. The spec's resize section (the user's uncommitted edit) should record whichever is kept; the controller does not edit it.
- Behaviour change: any Escape pressed inside the popup is stopped at the popup root, so page bubble-phase handlers no longer see it (reviewer found nothing relying on it).
- Minor, deferred:
  - `keypress` for Space/Enter on popup buttons still reaches the page (the brief named keydown/keyup only; keypress is deprecated and not seen used by the three sites, unverified).
  - Escape on a non-box control closes the popup even with a draft in the box (unchanged since v10).
  - The T6-1 test calls `beginFollowUp` directly, not through a Send click.
  - Not verified in a real browser: the IME Escape, focus after a mouse send, the corner feel.

## Batch C live results (2026-12-22) and the fixes before Task 15

The user's live run (1536 x 639): PASS on B0a–c, B1, B2, B3 (top), B4, B4b, B4c, B6, B7, B8; M1–M3 (Gemini app, claude.ai), M4a/b, M5a, M5b (highlight); I1, I2 (only keypress leaks, deferred), I3, I4, I5, I6a, I6c. **I6b: the user left the choice open ("keep / switch to follows pointer, slides back on release"); the bottom-anchored shortening stays until they pick.**

**Explain button: Task 12 fix rounds 5–6 (dbf73a0, 1e2c772): approved.**
- B5 failed live: the button did not hide when the words went behind the composer or the header, and it was placed onto the composer (item 2). Cause: the composer and header are drawn OVER the chat's scroll box, so the scroll-band clip never saw them.
- Fix: hit-testing (`coverage.ts`, `document.elementsFromPoint`, our own hosts skipped). A point is covered when the element on top is outside the adapter's transcript root (and not its ancestor), OR when it, or an ancestor below the root, is `position: fixed/sticky` and does not contain the selection's start. Covered lines count as hidden. Covered spots are blocked (the button moves, else it hides). A throw means "not covered" (today's behaviour). No site selectors.
- `window.__glossCoverage()` prints, structure only, what each word point and button spot hit and why. A debug-toggle line (once per load) counts tall fixed or sticky elements inside the root.
- In Chromium, the composer inside the root, inside the scroller, or outside; the header the same: words under them hide the button; spots on them are never used (0 px overlap); an ordinary mid-chat selection is unchanged.
- Not verified on the live sites. The root excluding each site's composer is inferred from the fixtures (they hold no composer). Re-run B5 on all three sites, the Gemini app first (its root is the scroller itself).
- Deferred:
  - A composer with `position: absolute` INSIDE the root is invisible to both tests (`__glossCoverage()` would show it).
  - A selection that starts outside a sticky element and runs into it (a stuck heading) counts those lines as covered; errs toward hiding.
  - Style reads grow with the visible selected lines (about 55 hit tests and 22 style reads, about 1.1 ms, for 22 lines).
  - A stray spacer next to the root can block gutter spots (the worst case is a hide).
  - `getTranscriptRoot()` once per selection is by reading, not pinned by a test.
  - claude.ai's "Claude is AI…" line: if its container has `pointer-events: none` the hit test skips it (unverified).
  - The scroller fallback now takes the outermost scroller.

**ChatGPT text, the reason-popup quote, Simplify focus: Task 13 fix rounds 2–4 (b0c4f57, 831454f, 0788385, a690d12, f803fda, c887b97, f984dde): approved.**
- 3a: a ChatGPT selection across blocks gets the same cleaned, line-keeping text in `<paragraph>` as in `<highlight>` (it was raw textContent). A single-block `<paragraph>` is unchanged. The v5 400-token trim still applies.
- 3b: the code header chrome is left out of the cleaned walk (the reader's `[data-markdown-copy="exclude"]` rule).
- 3c: blank lines inside code are kept; between paragraphs they stay collapsed.
- Review round 2, Important (fixed): the learning widget's live parts (captions, sliders, "Give feedback") reached a cross-block `<paragraph>` and `<highlight>`; now left out through the reader's `widgetPartAt`; its formula still comes through as TeX. No widget marker in the selected text (the implementer's choice; the reviewer accepted it).
- Review round 2, Important (fixed): the thread's `tabindex="-1"` took it out of the Tab order (Task 5 keyboard scrolling). Now the tabindex is set only for the programmatic focus and removed on blur.
- Review round 3, Important (fixed): a code-only `<highlight>` over a `.cm-gap` went out raw with no marker. Now `CODE_BETWEEN_NOT_ON_PAGE` is written between two selected code pieces in both sections.
- Item 4: the reason popup's quote (e.g. "Reload the page once…") is the adapter's cleaned selection text on every site; a throw falls back to the raw text.
- Item 5: Simplify uses `aria-disabled` (plus a busy flag) instead of `disabled`, so focus stays on it while it runs; at the simplest level focus moves into the thread.
- Deferred:
  - The `&& oneBlock` guard can't be killed by a mutation test (unreachable distinction today).
  - A code-only selection with no pill, formula or gap still sends the browser's raw selection text: verified in Chromium to keep blank lines and indentation, and the toolbar labels only appear when the header is selected, which forces the cleaned path.
- All of these were implemented and reviewed on Sonnet (the Opus weekly limit).

## Re-test of the fix round (2026-12-23) and the fixes before Task 15

The user's re-test at 1536 x 639 passed: B3, B5a–c on claude.ai, B5d on all three sites, M5b, M6a, the learning widget, Simplify focus, the simplest level and arrow scroll.
- The Gemini app's B5a: the composer is narrower than the text column, so the start of the line stays visible; the button stays left of the column. The user treats this as correct.
- M6b: `<paragraph>` is left out for multi-block selections. This is intended: the renderer drops a paragraph equal to the highlight (tested), and the cleaned cross-block paragraph equals the cleaned highlight; the whole message is still sent.
- The "Reload…" banner could not be reproduced (a brand-new chat worked at once, with a clean quote).
- **I6b decided: keep the bottom edge fixed when shortening a popup above its highlight.** The user updates the spec's resize section.

**Early stream ends (round S: dd23f93, 47757c7): approved.** The user saw "cut short" briefly on one chat (probably temporary on the API side).
- An in-stream `{"error":{code,status}}` is classified like its HTTP status and wins over `cut-short`.
- New kind `stream-dropped`: the body ended with no finishReason and no error, or a read failed while online. Its sentence: "The answer stopped early (a connection or temporary problem). Try again."
- Temporary wording: `server` "The Gemini API had a temporary problem. Try again in a moment."; `timeout` "The Gemini API took too long to answer (a temporary problem). Try again."
- Every end logs one service-worker line with the finishReason (or none), plus the code and status for an in-stream error, never message text.
- A pre-text in-stream error is retried like its HTTP status (500/503 twice, a minute or unnamed 429 four times, a per-day 429 and 504 never). Once text has streamed there is no retry.
- Behaviour change: a mid-stream network error while online used to show the offline banner; it now shows the `stream-dropped` sentence.
- Deferred: only a top-level `error` object is recognised (a string `error`, or one inside an array, gets the keys warning and ends `stream-dropped` or `no-text`). The attempt number is not in the log line.

**ChatGPT's late chip (0694f6b item 3; 41250a7, 2a77687, 529ee20, 792fff8 item 2): approved.**
- Item 2: on ChatGPT, the first spot is on a selected row (beside the last line's end, else left of the first or last line's start), because the chip appears above or below, never on the row.
- `predictSelectionChipRects` (chatgpt.ts only) predicts the chip above (P2: 38 px above the first line, 170 × 30, left-aligned to the selection start) and mirrored below (8 px under the last line, a guess from the user's sighting), each widened 24 px on both sides (`CHIP_X_MARGIN`, the alignment is unmeasured).
- A predicted area blocks only on real overlap. A real chip inside a predicted area needs 2 px (`PREDICTED_CHIP_GAP`); elsewhere 4 px.
- All sites: once shown, the button keeps its spot (as an offset from the nearer selection edge, so it follows scroll) while that spot stays free; it moves only when the spot is blocked. Side effect: when a chip leaves, the button stays where it moved.
- Chromium, fake chip at 320 ms: one line stays at (714,296) with the chip above or below (the base jumped from (577,326) to (577,266)); multi-line stays at (625,392). Unit tests cover 18/22/24 px lines with chips at -20 to +20 px, above and below.
- Item 3: the A/B "Which option do you prefer?" turn says "This turn shows more than one ChatGPT answer to choose from. Pick one first, then try again."
- Deferred:
  - The below-chip offset and the chip's horizontal alignment are unmeasured (live check).
  - A last row starting less than 104 px from the window's left edge falls back to an "above" candidate.
  - The last resort does not check real chips (as before).
  - The one-line round 1 tests also pass on the old code (they pin the result, not the fix).
  - The Chromium harness duplicates the predictor's arithmetic.
- Implemented and reviewed on Sonnet (the Opus weekly limit runs until 2026-12-24 09:30 IST).

## Final Batch C re-check (2026-12-23, 1536 x 695): passed; Batch C closed by the user

- PASS:
  - B4 (ChatGPT: one word, a few words, three lines, each watched for 3 s every 250 ms): the button never moved and never touched "Ask ChatGPT"; it sits beside the end of the last selected line.
  - B5d (ChatGPT).
  - Regression: claude.ai and Gemini app placement unchanged; Explain works on all three sites.
  - The stream line: `complete; finishReason STOP; body ended cleanly (CRLF line ends); 5 text chunks, 498 characters; usage …`.
- **B4a measured, so the deferred offset item is closed.** The chip's left edge is exactly at the selection's start x. By default it sits above, 8 px above the first selected line (matches CHIP_PREDICTION.above 38 with a 30 px chip). It flips below only when there is no room above, 9 px under the last line. `CHIP_PREDICTION.below` is now 9 (374fcdb, read and checked by the controller: a constant and its comment). `CHIP_X_MARGIN = 24` kept on purpose as slack.
- Not checked: the A/B "Which option" message (the view did not appear). Left as is.
- Next: Task 15 (independent whole-branch review) on Opus, once the weekly limit resets (2026-12-24 09:30 IST).

## Task 15, independent whole-branch review on Opus (18b681d..f4ac488; fixes 1ef2852..2805197, then c5412da): approved

Review: ready to merge after fixes; 0 Critical, 2 Important, 8 Minor. Extra attention on the parts built only on Sonnet (Task 13's ChatGPT text building, Task 14, the post-Batch-C fixes); Task 14 keys, resize vs the spec, coverage, chip prediction, stream errors, no text in logs and no renames all checked out.

Fixed (each test-first; re-reviewed twice on Opus, all addressed, no new Critical/Important):
- **I1 (ChatGPT):** inline code and pills stay in their sentence (the code test reuses the reader's `CODE_AREAS`, no new selector); left-out text never starts or ends a line; a table row is one line, cells joined with ' | '. Found beyond the review: a real pill is a `<div data-pill>`, which also broke the line.
- **I2 (all three sites):** a partly selected formula is its glyphs once, never KaTeX's MathML and TeX copies. Found beyond the review: claude.ai and the Gemini app sent the triple through the `range.toString()` fallback ("a2+b2=c2a^2 + b^2 = c^2a2"); dropping a hidden copy now counts as cleaning. Side effect, accepted: such a selection's highlight and quote are the cleaned text, not the browser's.
- **M-a:** claude.ai's cleaned highlight and quote keep code indentation.
- **M-b:** "code not on the page" markers are stripped from the keyword and embedding queries; the prompt keeps them. Explain path and `__glossPrompt` only (`__glossHybrid`/`__glossSearch` still search raw text: debug only, accepted).
- **M-c:** a `<paragraph>` equal to the highlight up to whitespace is not sent twice.
- **M-d (Task 10 N3):** a kept popup that cannot find its highlight backs off (250, 500, 1000, 2000, 4000 ms) and stops; scroll, resize or zoom restarts it, finding it resets it. Accepted: a highlight that returns after about 8 s with no scroll, resize or zoom stays docked until one happens.
- **M7:** `classifyStreamError`'s doc comment is back above it.
- **P (the user's ruling on fix concern 3, 2026-12-23):** a multi-block `<paragraph>` on claude.ai and the Gemini app is built like ChatGPT's: one line per block, code indentation kept without chrome, whole formulas as TeX, partial ones glyphs once, reader exclusions left out. Single-block paths, claude.ai's tool-use start-block rule and question paragraphs unchanged. On claude.ai one cleaning now serves highlight, quote and paragraph, so the highlight also loses the code language label and each prose block is one line (re-review: no wrong-content case; in-block line breaks exist only in user messages, which this path never cleans). No list markers in the multi-block paragraph, as on every site's single-block paragraph (keeps M-c working; the message keeps the markers).
- **P2:** an empty table cell between two selected cells keeps its ' | ' slot on all three sites (written `A | | C`, one space less than the readers' `A |  | C`, same columns).

Deferred (Minor, not fixed):
- From the review: cross-paragraph selections do not centre the message window (not new); rare 429 waits; a focus edge case; a whitespace-only quote mismatch.
- An empty first or last cell of a fully selected row gets no slot. A header row with an empty top-left corner sits one column left of its data rows in the highlight and paragraph; the source message keeps the right rows. Ruling: parked (no second fix wave); cost if wrong, a slightly misaligned comparison-table highlight.
- A claude.ai selection holding only an excluded part plus code chrome (the hidden "Claude responded" heading to a code block's icon) cleans to nothing and falls back to the raw selection text. Narrow: the heading is hidden and not selectable, and no answer words are selected either way. Ruling: parked.
- No claude.ai fixture has a table: the new paragraph may include cell text the reader does not index (more context, not wrong context). Needs a capture of a claude.ai answer with a table.
- A `<br>` inside a claude.ai answer glues the words on either side, in the reader as before (pre-existing, no fixture has one).

Final checks at c5412da: 1856 tests in 85 files pass, compile clean, build check "13 files, no characters Chrome rejects", golden test unchanged.

## Live check of c5412da (2026-12-23, 1536 x 695) and Task 15b

PASS: 1-8, 11 (ChatGPT); 12-18 (claude.ai); 19-21 (the Gemini app); 24, 25; 26 (the Gemini app `__glossPrompt` "Understanding Volcanoes": message 10015, question 10014, recent 10013, excerpts in chat order, highlight and paragraph right; `__glossSearch`/`__glossHybrid` clean on all three sites). Check 6 showed the browser's own selection text held a partial formula twice ("c=a2+b2 c= a2+b2"), so sending the cleaned text (I2) is right.
Partial: 9 (the marker shows in `<paragraph>` and the message, but ChatGPT's code box keeps a selection inside itself, so no selection reached the hidden part); 10 (no chat long enough to leave full-chat mode; left to the tests).

Failures, fixed in Task 15b (5ce47df, c131d42, c3c1771; fixtures 4f5bd92; fix round 1 f3daf24..20ed3b8; fix round 2 7a40913; Opus review, two scoped re-reviews, approved):
- **Item 1, claude.ai tables (recurring-failure-mode class):** claude.ai's reader never read tables (`BLOCK_SELECTOR` had no table), so a table was missing from the whole message, nearby messages and the index, with no warning. Now one `list-item` block per row, cells ' | ', header first, formulas once as TeX, empty cells keep their slot. `CHUNKER_VERSION` 4. Fixture `claude-table.html`. The "no words lost" test never checked tables (it counted a table as code chrome whenever the answer also had a code block); it now uses the adapter's rule. The golden snapshot did not change: `short-chat.html` has no real table (only a class string); a test transplants the captured table into it for the old layout.
- **Item 2, the Gemini app 2026-12 ran code (recurring-failure-mode class):** the v11 rule (`code-block` + `.code-result-divider`) did not match the 2026-12 layout, so "Show code" plus the icon ligature ("Show codecode"), the ran code and its output entered the index and every prompt. Now `[data-testid="ice-code-block"]` is excluded (toggle, code, output), per block, never by `aria-hidden`/`inert`/`aria-expanded`; collapsed and open captures give identical output; the old rule still matches the old capture. Ruling (the user left it to the controller): keep the v11 decision, left out with no marker. Also fixed: a selection across ran code left U+0001 control characters as a line (both layouts); new named exclusion `question expand toggle` (`user-prompt-collapse-toggle`). Fixtures `gemini-app-2026-12-ran-code.html`, `-open.html`.
- **Item 3, the Gemini app:** a selection across list items had a blank line between items; now one line per block (highlight, quote, `<paragraph>`), code keeps indentation and its own blank lines.
- **Fix 1 (review Important):** on claude.ai and ChatGPT a multi-block highlight and quote used the browser's own text; now one line per block, as on the Gemini app (the user's ruling: all three sites alike). Counted by block, so two lines of one code block keep the browser's text; questions unchanged; M-c still drops an equal `<paragraph>`. Probe: 1,580 selections over 9 fixtures lost no non-whitespace character except the code language label (dropped on purpose).
- **Fix 2:** claude.ai `<paragraph>` for a highlight in a table is its row as indexed, also for a table inside a list item or a `<p>` inside a cell (not in any capture; tested by transplanting the real table).
- **Fix 3:** the Gemini app, "Python" and "Code output" inside ran code get the ran-code reason (the enclosing exclusion with a reason wins).
- **Fix 4:** the Gemini app, reason-less excluded parts inside a question (Expand arrow, copy/edit buttons, attachment name) get a reason worded for the question (wider than asked; the re-review kept it).
- **Fix 5:** ChatGPT, a selection across cells of one table row keeps the browser's own text, as on claude.ai and the Gemini app (ruling: the reviewer's recommendation); its `<paragraph>` is the whole row as indexed. Two or more rows: one line per row with ' | '.

Deferred (Minor):
- Old-layout claude.ai tables are covered only by a transplant, not a real capture.
- The first code line of a highlight loses its leading indentation (the browser text does too; not a regression).
- claude.ai: a selection from a list item's own text into a table inside that item gets the item's text as `<paragraph>` (same as a list item holding a code block; no capture).
- ChatGPT: a table inside a list item or quote (no capture) would count a multi-row selection as one block.

Final checks at 7a40913: 1906 tests in 88 files pass, compile clean, build check "13 files, no characters Chrome rejects", golden snapshot unchanged.

## Live check of 7a40913 (2026-12-23, 1036 x 695) and Task 15c

PASS: claude.ai 1, 2, 3, 5, 6, 7; ChatGPT 8, 10, 11, 12; the Gemini app 13, 14, 15, 17, 18, 19, 20; 22 (Explain, `__glossSearch`, `__glossHybrid`, `__glossPrompt` on all three sites). Check 5: `__glossSearch('graph')` on the claude.ai table chat returns the answer's chunk 0 (144 words with the table), "indexed 2 of ~2 messages". Also seen live: the friendly "The Gemini API had a temporary problem. Try again in a moment." message.
Check 21: not testable by hand (the Expand arrow and copy/edit buttons cannot be selected alone; a drag onto the arrow clicks it); the "keyboard_arrow_down" ligature does not leak into a question selection. Tests only.
Checks 4 and 9: a selection across cells of one row gave the cleaned row ("Triangle area | $A = \frac{1}{2}ab$ | Uses the two"), not the browser's text, because those rows hold a formula and so went through the formula cleaner; a row with no formula still gave the browser's text (tabs). The user prefers the cleaned row.

Fixed in Task 15c (183e0f6, 57ba2e8; fix round 1 c4bc20e; fix round 2 628a93b; Opus review approved with 8 Minor, scoped re-review approved):
- **Fix 1 (check 16 FAILED):** the Gemini app, a drag from "Show code" into the next paragraph had the right quote but was refused with the ran-code reason: the refusal looked at the selection's start node only. Now, on all three sites, a selection that starts or ends in an excluded or unread part is explained from its readable words, without the part's text; the part's reason is given only when nothing readable is left. claude.ai and ChatGPT (the learning widget's live part) had the same start-node refusal. Each site now has one predicate for both "refuse" and "move the start" (`inExcludedPart`, `inUnreadWidgetPart`), so they cannot drift. **This reverses Task 0b fix 2 on claude.ai** (chip or tool-row characters plus answer text were refused; now explained without the chip text).
- **Fix 2 (checks 4 and 9), ruling:** a selection across cells of ONE row is always the cleaned row on all three sites, formula or not (cells ' | ', whole formulas TeX, partial formulas glyphs once, empty middle cell keeps its slot). Inside one cell: the browser's text. `<paragraph>`: the whole row as indexed. Reverses the "browser text" half of Task 15b fix 5. Why: the browser's text has tabs and each formula three times; the user prefers the cleaned row; one rule with or without a formula.
- **Fix round 1 (review Minors 2-5, 7, 8):** cross-message tests for a start in an excluded part (the Gemini app ran code into the next question, on a page spliced from two real captures: no capture has ran code followed by another turn); stronger assertions; a Gemini app list-marker start test; ChatGPT `li` dropped from the one-row rule (a list item in a cell has the item as `<paragraph>`, as indexed).
- **Fix round 2, found by round 1's new test (existed before 15c):** a drag from an answer into the next question put the question row's hidden screen-reader heading ("You said: …") and its time/buttons into the highlight and quote on claude.ai; ChatGPT had the same hidden "You said:" / "ChatGPT said:" `h4` per turn. Now named exclusions for selection cleaning (`CLAUDE_QUESTION_EXCLUSIONS` in `claudeExclusions.ts`, read off all six claude.ai fixtures with question rows, both layouts; ChatGPT's role heading), tested with an accounting test over every question row. Never indexed before either, so `CHUNKER_VERSION` is unchanged. ChatGPT's cross-message `<paragraph>` is now the cleaned, line-keeping text (no pills, code chrome or headings) instead of the collapsed raw selection. The Gemini app has no such heading.

Deferred (Minor):
- claude.ai old layout (short-chat.html): an answer's own hidden text ("Claude responded:", "Thought for 1s", its time) still enters a drag across it (pre-existing; the fixtures suggest the layout is no longer served).
- A selection wholly inside a claude.ai question row's hidden parts (only the "You said:" text or the time) cleans to nothing; the outcome (silent no-op or a reason) is not pinned by a test. Low impact: `sr-only` text or a small time label.
- ChatGPT: no cross-message test from the widget (its one capture has the widget mid-answer).
- Not captured, tested on edited pages only: a formula in a table on the Gemini app (2026-12); ran code followed by another turn; the thinking panel (synthetic text in a real panel).

Final checks at 628a93b: 1974 tests in 90 files pass, compile clean, build check passes, golden snapshot unchanged.

## Task 16 live pass (2026-12-23) and Task 16a

PASS (the user's smart pass, re-running what changed since the last runs): ChatGPT light+dark B1/T10, T4/T5/T8, V1-V5, V11, V15, V16, U3-U7, P1/P1a, D1/D2/D4-D8/D13, X2a, F1/F2, S1; claude.ai dark C3, C6, C8, C9/H14; the Gemini app dark+light B1/B2, V1/V3, U3-U6, G1, G1a, G1b, G2b (10000-based numbers, order and labels right), G7, G7a, G9, G10/G10a, H2, H10, H10b ("/" opens our box, no leak into the Gemini app's composer); and the user's own lines B0b/B0c, B6/P9, P2, P8, P3, D9, P6, D12, D15, P13f, P13h, V10, L2, E1a/b, E3, E4, E5/Y1a-d, K1, K2, Z4, X1b, Y5b/Z3, X3b/c, T6.
- **T9 confirmed live** (open since v10): after 9 follow-ups the footer reads "4 earlier follow-ups left out to fit the thread budget".
- **V6a "+1 more" confirmed live** (open since Task 4): a 16-message ChatGPT chat, the last question edited, a jump to the top, Explain: the short line "This part of the chat isn't connected…", ⓘ "+1 more", the full note starting "This chat changed earlier on this page…".
- A mid-stream 503 seen twice live ("code 503, status UNAVAILABLE, after 26 text chunks"): the temporary-problem message, the typed question back in the box, Try again worked.
- C2: a claude.ai tool row's text can't be selected (a double-click selects nothing), so no button; harmless.
- Cited, not re-run: the claude.ai light look (passed on ChatGPT and the Gemini app); G3 and G6 (passed 2026-12-20; no chat at hand with a stopped answer or source chips).
- Confirmed still open (finding 3): placed below the highlight, the popup can cover the site's composer (ChatGPT and the Gemini app). The deferred Task 10 item: the popup's off-screen rule has the header/composer gap and could reuse `scrollClip.ts`.

Fixed in Task 16a (ca424be, 3e37908; fix round 1 e4d244b; Opus review approved with 4 Minor, scoped re-review approved):
- **Fix 1 (finding 1):** with focus on a popup control, "/" opened our box but ALSO typed "/" into ChatGPT's composer (the v1 rule: the main chat is never changed). Cause: `onSlash` stopped the key in the bubble phase on the popup, after ChatGPT's capture-phase listeners (probed on the logged-out page: three on window, eight on document). Now a `window` capture-phase keydown/keyup listener, registered once at content-script start and scoped to events whose composed path is in our popup host, takes "/" (stopImmediatePropagation) and runs our own handler. **Inference, not verified on a logged-in ChatGPT:** a window capture listener ChatGPT registers before document_idle would still run first; the remedy then is a document_start guard script (a manifest change), not built. Side effect: "/" in a popup with nothing to open yet (loading) no longer reaches the page.
- **Fix round 1 (review Minor 2):** ChatGPT's window keypress listener types any character into its composer when the focused element is not editable, and with focus in our shadow root that is our host. A window capture-phase keypress stop now hides every keypress from inside the popup except our own text box (stop only, never preventDefault, so Enter/Space still activate our buttons; nothing of ours listens to keypress). Minor 1: the "/" keyup latch resets on any keydown that is not ours.
- **Fix 2 (finding 2), no production change:** a slider VALUE in ChatGPT's widget is the text of an `<input type="text">` (no text node in the fixture); Chromium reports a selection inside a text box as collapsed, so no button has shown there since v1 (v11's B2c checked a caption). Ruling: not built (a selection inside a text box is not the page's selection on any site); V12-X7a reworded to a caption; a Known-limitations line. New `src/content/excludedPartButton.test.ts` proves, through the code that decides the button, that a selection wholly inside an excluded part shows the button and gets its reason on all three sites (ChatGPT captions and slider labels; claude.ai chip and tool row; the Gemini app ran code, card, inserted image), and pins the slider-value limitation. (Commit 3e37908's title reads as a behaviour fix; it is tests only.)

Deferred (Minor):
- Space, Enter and Escape on popup controls still reach the page's capture-phase listeners (the same gap as "/"); moving them to window capture would stop our own handlers (send, Ask, the grip). No harm seen.
- A plain letter's keydown (not its keypress) on a popup control still reaches the page; only a site acting on a letter's keydown would notice.
- The box's identification by `composedPath()[0]` assumes an open shadow root (WXT's default), as `slashIsOurs` already does.

Final checks at e4d244b: 1994 tests in 92 files pass, compile clean, build check passes, golden snapshot unchanged.

## Task 16b: an early page-world key guard on ChatGPT (2026-12-24)

Live re-check at e4d244b (logged-in ChatGPT, the Gemini app): V12-U7a passed on both ("/" with Simplify or the header focused opens and focuses our box; the composer stays empty); V12-U7b passed on the Gemini app and for typing in our box on ChatGPT; V12-X7a passed (the Pythagorean slider widget has no caption, so a slider's letter label "a": the widget reason with ⓘ, `.popup-banner-text` weight 400). **V12-U7b FAILED on ChatGPT:** "a" with Simplify or the header focused was typed into ChatGPT's composer. The user's logging: at window capture `prevented=false, activeElement=HIGHLIGHT-EXPLAINER-POPUP`; from document capture on, `prevented=true, activeElement=` ChatGPT's composer. A ChatGPT window capture keydown listener, registered before our content script (document_idle), moves focus and inserts the character itself (the case Task 16a predicted). The user asked for the early page-world script.

Built in Task 16b (e0d4c4c, a63b8d8, 8376365, 311f0fc; Opus review approved, 0 Critical, 0 Important, 3 Minor):
- `pageKeyGuard` as a second content script, `world: 'MAIN'`, `runAt: 'document_start'`, **chatgpt.com only** (ruling: the only site that needs it; Google pages enforce Trusted Types on page-world code; cost if wrong: one more `matches` entry). A window capture keydown listener registered before ChatGPT's takes typing keys (one character, no Ctrl/Meta/Alt; AltGr counts as typing) and "/" when the target is our popup host and focus is not our text box: preventDefault + stopImmediatePropagation. Leaves Space, Enter, Escape, Tab, arrows, every other key our popup handles, and IME composition. The decision is a pure function, tested directly.
- Hand-back: stopping at window capture in the page world also stops our content script's listeners, so the guard dispatches a CustomEvent with a string detail on our host; the popup runs the existing "/" behaviour (tests: "/" handled exactly once; removing the stop or the hand-back fails them). Typing keys are handed back only to reset the 16a "/" keyup latch. The 16a isolated-world guards are kept (other sites, later listeners).
- The guard holds no data, settings or key, calls no `chrome.*`, logs nothing, and only reads the active element / composed path and dispatches the one event. The page can remove it or spoof the event; a spoofed event is ignored unless the popup is visible and at worst opens our own box.
- Built manifest: the new script is MAIN world, document_start, chatgpt.com only; the existing content script entry is identical to a build without it.
- CLAUDE.md: the Trusted Types gotcha names this one page-world script and why it exists.

Deferred (Minor, from the review):
- A "/" taken while the popup is not yet (or no longer) visible is handled zero times (eaten, nothing typed, nothing opened). Harmless; the hand-back comment could say it is intended.
- The Explain button host is not guarded (brief scope). Live line V12-U7c; widen only if it leaks.
- macOS Option+letter types with `altKey` and is not taken (Windows-only user; matches "no Alt").
- Live-only proofs: a page-world stopImmediatePropagation stops the content script's listeners, and the page-world CustomEvent reaches the content script with its string detail (V12-U7a on ChatGPT shows both).

Final checks at 311f0fc: 2061 tests in 95 files pass, compile clean, build check passes, golden snapshot unchanged.

## Task 16c: typing keys on our hosts reached claude.ai's composer, and the Explain button on ChatGPT (2026-12-24)

Live re-check of Task 16b (logged-in claude.ai, ChatGPT, the Gemini app): ChatGPT U7a (the hand-back works), U7b, "abc" in our box, Escape (box, then popup); the Gemini app U7a, U7b; claude.ai U7a: PASS.
FAIL 1, ChatGPT V12-U7c: "a" with the Explain button focused was typed into ChatGPT's composer and the button hid (the page-world guard covered only the popup host).
FAIL 2, claude.ai V12-U7b (first run there): "a" on Simplify or the header was typed into claude.ai's ProseMirror reply box. The user's logging: window capture and document capture `prevented=false, activeElement=HIGHLIGHT-EXPLAINER-POPUP`; document and window bubble `prevented=true, activeElement=` ProseMirror. A claude.ai listener on the bubble path between our host and `document` ignores defaultPrevented, focuses its composer and inserts the character.

Built (f38c82c, 0c74423, d6c706f, f851e24; fix round 1 fac0c64; Opus review approved, 0 Critical, 0 Important, 4 Minor):
- The content script's `window` capture guard (all three sites) takes every typing key and "/" outside our text box on BOTH hosts (popup and Explain button), not only "/" on the popup; the button's keypresses are kept from the page too. Window capture runs before every document and bubble listener, so it covers claude.ai and future-proofs the Gemini app (which passed). It cannot beat a page window-capture listener registered earlier (ChatGPT's), which the page-world guard covers.
- The page-world guard (chatgpt.com only) also covers the Explain button host; a key taken there is handed back to nothing (the button has no "/" or letter behaviour).
- Fix round 1 (review Minors 2 and 4): the Escape test asserts that no bubble-phase page listener sees an Escape past the popup root; a comment at the button's key listener notes it is created before the popup, so a key taken on the button never resets the popup's "/" latch. Ruling: this round (one assertion, one comment) gets no separate scoped re-review; the final whole-branch review covers it. Cost if wrong: a test assertion that does not hold, caught there.

Live re-check of Task 16c: ALL PASS. claude.ai U7b (Simplify and header; focus stays in the popup), U7c (reply box empty, button stays), U7a, "abc" in our box, Escape (box, then popup), Enter on the focused Explain button opens the popup. ChatGPT U7a, U7b, U7c (button stays), "abc", Escape, Space on the focused Explain button opens the popup, Escape on it hides it. The Gemini app U7a, U7b, U7c, "abc", Escape, Enter on the button. So the content-script guard is enough on claude.ai and the Gemini app (review Minor 1, the CLAUDE.md line, stands as written).

Deferred (Minor):
- Keyups of typing keys on our hosts still reach the page (type nothing; the brief scoped keydown and keypress).
- Enter and Space keydowns on the Explain button still reach the page (its own activation keys).
- Known limitation (CLAUDE.md): Tab after a selection does not reach the Explain button; its host is the last child of `<body>`, so focus goes to the site's next control (ChatGPT: "Copy message"). For the checks the user focused `.explain-button` directly.

## v12 complete (2026-12-24)

Task 16 passed on all three sites. CLAUDE.md "Current status" marks v12 complete (v6 next), with a v12 summary and four new Known limitations: text inside a text box (the widget's slider values); the popup can cover the composer; Tab does not reach the Explain button; the page-world script on ChatGPT.

Final checks at fac0c64: 2090 tests in 96 files pass, compile clean, build check passes, golden snapshot unchanged.

## Final whole-branch review (2026-12-24) and its fix wave

Final review (Opus, 18b681d..d396d80; the 40 commits since Task 15's review read in full, the rest for integration): **ready to merge**, 0 Critical, 0 Important, 9 Minor. None of the deferred or parked items here must be fixed before merge; the rulings checked against the code need no revisiting.

Fixed in one wave (ba3df9a, 0eeb5b6, 4035db4, 4daa784, 42fb019; scoped re-review approved, no new issues):
- Minor 1: claude.ai inline text glued words at a `<br>` and between two block children (`<td>a<br>b</td>` read "ab"), reachable through every table now that tables are read. The fix applies to all claude.ai inline text (a `<br>` in an ordinary paragraph glued words the same way). `CHUNKER_VERSION` 5, so claude.ai chats are re-chunked once. No capture has one: tested by inserting a `<br>` and a two-`<p>` cell into `claude-table.html`.
- Minor 2: Space and Enter keydowns on the focused Explain button no longer bubble to the page (as the popup root, Task 14 M8); they still activate it.
- Minor 5: CLAUDE.md's key-isolation bullet says the keys never TYPE into the chat; their keyups still reach the page.
- Minor 6 (W1, open since Task 0b): `__glossSearch` / `__glossHybrid` no longer suggest scrolling when every message is indexed.
- Minor 7: `chunker.ts`'s version comments name the Gemini app's 2026-12 ran-code exclusion under v4 and the `<br>` fix under v5.
- Minor 8: the toolbar icon opens the settings page through the existing `openOptions()` (no new permission, no popup page).
- Minor 9: the mojibake in `claudeToolUse.test.ts` restored.

Open, need a live probe before any fix (review Minors 3 and 4):
- Paste and drop on popup controls outside the box are not isolated: Ctrl+V with focus on Simplify, or a file dropped on the popup header, may reach the page (ChatGPT has a page-wide drop zone). Probe on ChatGPT; if either reaches the composer, stop `paste`, `drop` and `dragover` from our popup host as the box already does.
- ChatGPT: a selection whose start lands outside both question and answer (a turn's hidden role heading, the gap between turns) is still refused though readable words follow (predates v12; a mouse drag may not reach it). If a live drag from above an answer is refused, widen the refusal predicate passed to `trimToReadable`.

Live lines for the fix wave (not yet run): Space on the focused Explain button on claude.ai opens the popup and types nothing; the toolbar icon opens the settings; `__glossSearch` on a fully indexed chat has no scroll hint; a claude.ai table with a `<br>` in a cell reads its words apart (if one is at hand).

Final checks at 42fb019: 2096 tests in 96 files pass, compile clean, build check "14 files, no characters Chrome rejects", golden snapshot unchanged.

## Live checks of the final fixes, and the spacer fix (2026-12-24)

PASS: Space on the focused Explain button on claude.ai opens the popup and types nothing; the toolbar icon opens the settings; `__glossSearch` on a fully indexed chat has no scroll hint. Not run: a claude.ai table with a `<br>` in a cell (no such chat; rests on the tests).
Probes (final review Minors 3 and 4): on ChatGPT, Ctrl+V with Simplify focused and a file dropped on the popup header reach nothing (no fix needed). **A drag starting in the gap above an answer was REFUSED** ("an unfamiliar message layout"): the selection started in an empty spacer DIV at the top of the answer turn, below the question bubble (`anchorOffset` 0); the same words started on the heading explained normally.

Fixed (d3780d7, 4933caa; fix round 1 bb7fc0b; Opus review approved with 4 Minor, all fixed; scoped re-review approved):
- **ChatGPT:** the shared refuse/move predicate now also covers a point inside a turn but outside both the question bubble and the answer; the start moves to the first readable words. Keyed on structure, never the spacer's generated or Tailwind class. A move goes ahead only if everything it skips is text cleaning already drops (the hidden role heading, the timestamp); any other text there keeps the "unfamiliar message layout" reason and its log (a layout we have not seen).
- **The Gemini app had the same shape:** a drag starting in the gap between question and answer was refused (both layouts), and one ending in the empty placeholder under an answer got a `<paragraph>` of only the selected words. Same fix and guard; the guard's exclusion arm is tested with disclaimer text inserted into the real, empty `model-response-disclaimers` element.
- **claude.ai** never refused (the row is the message), but a drag from the empty `<i>` at the top of an answer row got a `<paragraph>` of only the selected words instead of the code block. A text-less point beside the message text is now moved onto the words (move only, never refuse: refusing a readable row would be silence there).
- Fix round 1: after a move, a highlight inside one block kept the moved range's own text only in a question bubble (keeps typed line breaks); answers keep the cleaned text (raw range text would run CodeMirror lines together). claude.ai (highlight) and the Gemini app (quote) also lost the break; all three now share `highlightAfterMove`, used only when an end of the selection is beside the messages. Each tested for exact equality with a selection started on the words.
- No capture has the spacer (seen live 2026-12-24): the tests insert an empty `<div class="w-full shrink-0 h-4">` into a real ChatGPT capture, where it was seen. No capture has a multi-line ChatGPT or claude.ai question: a `\n` is inserted (the Gemini app uses a real one).

Deferred (Minor):
- A point exactly BETWEEN two turns or rows (in no turn) is still refused as "not part of a chat message" on every site, pinned by tests; whether a mouse drag can start there is unconfirmed.
- On claude.ai the move rule covers more than the refuse rule (deliberate, see above).
- The answer-side choice after a move (cleaned text) rests on reasoning: the tests cannot reproduce the browser's own selection text.
- An unreachable null fallback in the Gemini app's move path has no comment.

Final checks at bb7fc0b: 2120 tests in 97 files pass, compile clean, build check passes, golden snapshot and `CHUNKER_VERSION` unchanged.

Live re-check of the spacer fix (2026-12-24): PASS. ChatGPT, a real mouse drag from the spacer into the first paragraph is explained, with the highlight, message and surrounding sections identical to a selection started on the heading. claude.ai and the Gemini app: a mouse cannot start a selection there (Chrome snaps the start into the answer's or the question's text); scripted ranges at offset 0 of claude.ai's answer content container and the Gemini app's model-response section are explained (claude.ai: `<paragraph>` the whole first block). Ordinary selections unchanged on all three sites. "Exactly between two turns": no mouse drag can start there on any site; left pinned by tests.
