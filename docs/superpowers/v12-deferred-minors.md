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
