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
