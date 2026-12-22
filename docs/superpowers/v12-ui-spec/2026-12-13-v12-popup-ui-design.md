# Gloss popup: UI design options (v12)

> Exported from the design doc on 2026-12-13. Picks are final. Logo: option C (Explain bubble). The popup mock-ups still draw the old small highlighter mark in the header and on the Explain button; in the build that mark is the logo C mark without its tile (bubble + highlighted line, drawn in currentColor).

Dec 12, 2026 · @Parth Singh

Two things are decided: the popup always closes on an in-app chat switch (D4 A), and you can drag it anywhere inside the chat window. Everything else below is your choice. Each table lists the options for one part of the popup, with my pick in the last column.

## Theme and colours

My pick: the popup copies the light or dark look of the chat site it is on, with a Light / Dark / Auto override in settings. claude.ai, ChatGPT and the Gemini app each have their own theme switch, separate from Windows, so the Windows setting alone can disagree with the page.

| Decision | Option a | Option b | Option c | My pick |
| --- | --- | --- | --- | --- |
| How light or dark is chosen | Match the chat site: read the page's background colour | Follow the Windows/Chrome setting (`prefers-color-scheme`) | Manual only, set in settings | **a**, plus Auto / Light / Dark in settings |
| How the popup stands apart from the page | Shadow only | Border only | Border in both modes, shadow in light mode, lighter surface in dark mode | **c**: shadows barely show on dark pages |

**Decided:** no accent colour. Every part of the popup and the Explain button uses only the light or dark greys of the current mode; buttons and focus rings stand out by contrast (dark on light, light on dark), and errors by an icon and bold text.

Proposed colours, one token per row. Every text pair below passes WCAG's 4.5:1 contrast for normal text (checked; ratio in brackets).

| Token | Light | Dark | Used for |
| --- | --- | --- | --- |
| Surface | `#FFFFFF` | `#2B2C31` | Popup background |
| Surface 2 | `#F4F5F7` | `#36373D` | Quoted highlight, code, input box, error and note banners |
| Border | `#D5D8DD` | `#4C4E55` | Outline, dividers |
| Text | `#1B1C1E` (17:1) | `#ECECEE` (11.8:1) | Explanation; error sentence in bold |
| Muted text | `#5E6268` (6.1:1) | `#A9ADB4` (6.2:1) | Footer line, labels, placeholder |
| Strong | `#1B1C1E`, white words (17:1) | `#ECECEE`, dark words (14.5:1) | Main buttons (Send, Try again, Open settings), the Explain button, focus ring |
| Soft | `#EAEBEE` (14.3:1) | `#3C3D43` (9.2:1) | Your follow-up questions |

The dark surface is a lighter grey than the three sites' own dark backgrounds on purpose: higher layers look lighter in dark designs, and saturated colours are softened to avoid glare.

## Size, shape and text

My pick: a 420 px wide popup with 15 px text at 1.55 line height, which gives about 55–65 characters per line, inside the 50–75 range readability studies recommend.

| Decision | Option a | Option b | Option c | My pick |
| --- | --- | --- | --- | --- |
| Width in a wide window | 380 px | 420 px | 460 px (today) | **420 px** |
| Maximum height | 50% of the window | 60% of the window | 600 px fixed (today) | **60%**, never more than 560 px |
| Corner roundness | 8 px | 12 px (today) | 16 px | **12 px** |
| Font | The system font (today) | The chat site's own font | A bundled font such as Inter | **System font**: no download, looks native on Windows |
| Body text size | 14 px (today) | 15 px | 16 px | **15 px** |
| Line height | 1.4 | 1.55 | 1.7 | **1.55** |
| Inner padding | 12 px | 16 px | 20 px | **16 px** |
| Text size control | None | A− / A+ in settings | Follows the browser's zoom only | **c** for now; b can come later |

Narrow windows keep your D2 pick: below 720 px the popup shrinks to 70% of the width, and below 480 px it becomes a strip docked to the top or bottom edge.

## Header and dragging

My pick: you drag the popup by its whole top bar, a small grip icon shows that it moves, and once you have moved it, it stays where you put it. Chrome's own guide for draggable panels recommends dragging from a handle rather than the whole panel, so text inside stays selectable.

| Decision | Option a | Option b | Option c | My pick |
| --- | --- | --- | --- | --- |
| What the title shows | "Explain" (today) | "Explain" plus the level ("· simpler") (today, after Simplify) | Gloss mark + "Explain" + level as a small badge | **c** |
| Quote of what you highlighted | None (today) | One line under the header, cut with … | Shown only after you drag the popup away | **b**: once the popup is moved away from the text, you still see what it explains |
| Simplify control | One "Simplify" button (renamed from "Simpler") | Simplify + "Back" to the previous level | A level menu (Normal, Simpler, Even simpler, Simplest) | **a** |
| Where you grab to drag | Anywhere on the top bar | Only a grip icon at the left of the bar | Whole top bar, with a grip icon as a hint | **c** |
| Where it can go | Anywhere, even partly off screen | Fully inside the chat window, 8 px from the edges | Mostly inside: at least the top bar stays visible | **b** |
| After you drag it | It stays put and stops following the highlight | It keeps following the highlight, at your offset | It snaps back on the next scroll | **a**, and it counts as "kept": it never closes on its own when the page scrolls |
| Next popup's position | Next to its own highlight, as normal | Where you last dropped a popup (this tab) | Your last spot, saved per site | **a** |
| Putting it back | Double-click the top bar to snap back to the highlight | A small "↩" button in the header | No way back; close and reopen | **a** |
| Keyboard instead of a mouse | Arrow keys move it 16 px when the grip is focused | None | Both arrow keys and the snap-back double-click | **c** (accessibility rules ask for a way to move it without dragging) |
| Narrow-window strip (below 480 px) | Not draggable, stays docked | Draggable like normal | Drag up/down only | **a** |
| Resizing by its corner | No | Yes, bottom-right corner | Yes, and remember the size | **c** (decided): width kept exactly, height used as a ceiling |

While dragging, the cursor is a closed hand, text selection is off for the top bar only, a drag starts after 4 px of movement so a plain click doesn't count as a drag, and a window resize pulls the popup back inside the window.

### Resizing and the remembered size

**Decided:** you resize the popup from its bottom-right corner, and Gloss-AI remembers that size for every later popup, on all three sites and in every tab.

- **Width** is kept exactly.
- **Height** is a ceiling: a short answer stays short, and a longer one grows to your height, then scrolls inside the popup.
- **Limits:** at least 280 × 200 px, at most the window minus 8 px on each side. In a smaller window the popup shrinks to fit for that time only; your saved size comes back once the window is big enough.
- **When it is saved:** when you let go of the corner, not while you drag.
- **Shortening a popup that sits above its highlight** (decided): if you haven't moved the popup, making it shorter keeps its bottom edge next to the highlight and brings the top down, so no gap opens. The corner can drift away from your pointer while you drag; that is accepted. Below the highlight, or after you've moved the popup, the top edge stays put as usual.
- **Back to the default:** double-click the corner handle, or press "Reset popup size" in settings.
- **Narrow-window strip (below 480 px):** no resizing, and the saved size is ignored there.
- **Placement:** resizing doesn't change where the popup opens or how it follows the highlight.

## Body: explanation, thread and loading

My pick: grey placeholder lines while waiting, then the text streams in with a blinking caret, and follow-ups show as a chat with your questions in grey bubbles. A text-shaped placeholder tells you what is coming; a plain "Thinking…" does not.

| Decision | Option a | Option b | Option c | My pick |
| --- | --- | --- | --- | --- |
| While waiting for the first words | "Thinking…" text (today) | 3 grey placeholder lines that gently shimmer | A small spinner + "Explaining…" | **b**, still (no shimmer) if Windows' reduce-motion setting is on |
| While text streams in | Text appears as it arrives (today) | Same, with a blinking caret at the end | Same, plus a "Stop" button | **b**; c can come later |
| Key terms | Bold, as Gemini writes them (today) | Bold, in a darker shade | Plain | **a** |
| Code inside an explanation | Monospace on a grey block | Monospace with colour highlighting | Plain text | **a** |
| Follow-up thread layout | Chat bubbles: your question on the right, tinted; answers plain on the left (today, roughly) | Q&A blocks with a "You asked:" label | Answers only, questions as small grey headings | **a**, using the Soft grey for your bubbles |
| Gap between thread items | 8 px | 12 px | 16 px | **12 px** |
| Scrolling inside the popup | Thin scrollbar that shows on hover | Always-visible scrollbar | Fade at the bottom edge when there is more | **a + c** |
| New text arriving while you scrolled up | Jump to the bottom | Stay put, show a "↓ New" pill | Stay put, no pill | **b** |

## Footer: context line, follow-up box and buttons

My pick: one short grey line about the context used (details on click), and an **"Ask a follow-up" button** in place of the typing box. The box only appears after you click that button. One filled button style for the main action, outlined buttons for the rest.

| Decision | Option a | Option b | Option c | My pick |
| --- | --- | --- | --- | --- |
| Context line ("8 excerpts · 62 messages indexed") | Always shown, full text (today) | Short line, full details when you click an ⓘ icon | Hidden; console only | **b** |
| Where the context line sits | Above the input (today) | Below the input, smallest text | In the header, as an ⓘ icon only | **a** |
| Follow-up input | Text box + separate Send button (today) | Rounded box with a Send arrow inside, grows to 4 lines | Hidden until you click "Ask a follow-up" | **c** (decided); once opened, the box looks like b |
| Placeholder text | "Ask a follow-up question…" (today) | "Ask about this…" | "Ask a follow-up (Enter to send)" | **a** |
| Main action style (Send, Try again, Open settings) | Outlined pill (today) | Filled pill in the Strong colour (dark in light mode, light in dark mode) | Text link | **b** |
| Secondary buttons (Simplify, ×) | Outlined pill (today) | Plain text button, outline on hover | Icon only with a tooltip | **b** for Simplify, **c** for × |
| Button size | 24 px tall (minimum the accessibility rules allow) | 28 px tall | 32 px tall | **28 px** |
| Hover and pressed look | Slight background tint | Tint + 2% grow | Colour change only | **a** |

### Follow-up box hidden until you ask for it

**Decided:** when the popup first opens, there is no typing box. The footer shows the context line on the left and an **Ask a follow-up** button on the right. Clicking the button (or pressing Enter or Space on it) swaps the button for the rounded typing box, with the cursor already in it. This keeps the first look of the popup short and calm: you only see the explanation until you choose to ask more.

How it behaves, step by step:

- **While the answer is loading or streaming:** no button and no box. The footer only shows the context line, so nothing can interrupt the answer.
- **When the answer has finished:** the Ask a follow-up button appears.
- **After you click it:** the box opens with a dark outline (light outline in dark mode) to show it is ready for typing. The Send arrow stays faded until you type something.
- **If you change your mind:** pressing Esc, or clicking elsewhere in the popup, while the box is still empty closes it and brings the button back. If you have typed something, the box stays open so you don't lose it.
- **After you send a question:** the box stays open for the rest of this popup, because you are now in a conversation.
- **Errors and the first-run card:** no button, since you need to fix the problem first.
- **Simplify** keeps working the same way; it doesn't open the box.

Options for the button itself:

| Decision | Option a | Option b | Option c | My pick |
| --- | --- | --- | --- | --- |
| How the button looks | Outlined pill with a speech-bubble icon and "Ask a follow-up" | Plain text "Ask a follow-up", outline on hover | Speech-bubble icon only, with a tooltip | **a** |
| Where it sits | Right end of the context-line row | Its own full-width row under the context line | In the header, next to Simplify | **a** |
| When it appears | Only after the answer finishes | Right away, greyed out until the answer finishes | Right away and usable while the answer streams | **a** |
| How the box closes again | Esc or click elsewhere, only while empty | A small × inside the box | It never closes once opened | **a** |
| Keyboard shortcut to open it | None | Press **/** while the popup has focus | Press **R** (reply) | **b** |

## Notes, errors and the Explain button

My pick: errors get a grey banner with an icon with one action button, small notes stay as grey text, and the Explain button becomes a solid pill in the Strong colour (dark on light pages, light on dark pages) with the Gloss mark so it can't be confused with the site's own chip.

| Decision | Option a | Option b | Option c | My pick |
| --- | --- | --- | --- | --- |
| Errors (wrong key, offline, quota) | Red text line (today) | Grey banner at the top of the body: icon, one sentence, one button | Banner in the footer | **b** |
| Information notes ("index still catching up", "search warming up") | Grey text in the footer line (today) | Small info banner like errors, in neutral colours | Only an ⓘ icon that shows the note on hover | **a** |
| First-run screen (no API key) | Same banner as errors | A centred card in the popup body: one line, "Open settings" + "Get a free key" | Opens settings straight away | **b** |
| Explain button look | Dark pill with "Explain" (today) | Solid pill in the Strong colour with the Gloss mark + "Explain" | Round icon-only button with a tooltip | **b** |
| Explain button size | 24 px tall | 28 px tall | 32 px tall | **28 px** |
| Explain button in dark mode | Same colours as light | Light pill, dark text | Follows the site's theme like the popup | **c** (gives b on dark pages) |
| Gloss mark (small icon) | A highlighter-pen stroke | A speech bubble with a spark | Just the letter "G" | **a**: it says "highlight" at a glance |

## Motion and accessibility

My pick: quick, quiet motion (150 ms in, 100 ms out), no motion at all when Windows' reduce-motion setting is on, and the basic accessibility items built in from the start, since they cost little now and are needed before publishing.

| Decision | Option a | Option b | Option c | My pick |
| --- | --- | --- | --- | --- |
| Popup opening | Appears instantly (today) | Fade + slight grow, 150 ms | Slide in from the highlight, 200 ms | **b** |
| Popup closing | Disappears instantly (today) | Fade, 100 ms | Same as opening, reversed | **b** |
| Following the highlight on scroll | Moves exactly with the text | Moves with a slight lag (smoothing) | — | **a**: a lag looks like it is sliding off |
| Reduce-motion setting on | All motion off | Fades only, no movement | — | **a** |
| Keyboard focus ring | 2 px outline in the Strong colour | Browser default | — | **a** (accessibility rules ask for at least 3:1 contrast) |
| Screen readers | Popup marked as a dialog named "Explanation"; streamed text read politely as it arrives | Nothing extra (today) | — | **a** |
| Keyboard focus on open | Stays on the page | Moves into the popup's input | Moves to the popup, then back to the page on close | **a** for a fresh popup (so reading isn't interrupted); **c** after you click into it |

The WCAG 2.2 rules behind these: buttons at least 24 × 24 px, a way to move anything draggable without dragging, and focused items never fully hidden.

## At a glance

(Diagram not exported. Images 04 to 06 below show the same layout.)

This is the layout my picks add up to. The drawing follows this page's own colours; the popup itself uses the palette in the colour table, in light or dark to match the chat site.

## Every popup state, light and dark

Each picture shows one moment in the popup's life, with light mode on the left and dark mode on the right. They use the grey-only colours from the Theme table above and my picks for everything else. The text is a made-up example about rainbows.

**1. The Explain button** appears just under your selection. It is a solid pill: dark in light mode, light in dark mode.

![The Explain button beside a selection, light and dark](v12-ui-images/01-explain-button.png)

**2. Loading.** Grey placeholder lines show where the answer will appear, and the footer says it is reading the chat. There is no follow-up button or box yet.

![Loading state with placeholder lines, light and dark](v12-ui-images/02-loading.png)

**3. Streaming.** Words appear as Gemini writes them, with a thin caret at the end. The footer shows only the context line.

![Streaming answer with a caret, light and dark](v12-ui-images/03-streaming.png)

**4. Finished answer.** The quote of what you selected sits at the top, then the explanation. The footer has the context line and the **Ask a follow-up** button; there is no typing box yet. Simplify sits in the header.

![Finished answer with the Ask a follow-up button, light and dark](v12-ui-images/04-finished.png)

**4b. Follow-up box opened.** After you click Ask a follow-up, the button turns into the typing box with the cursor in it. The outline shows it is ready, and the Send arrow stays faded until you type.

![Follow-up box opened and ready for typing, light and dark](v12-ui-images/04b-follow-up-open.png)

**5. After Simplify.** A small badge beside the title shows the level (here "simpler"), and the answer is rewritten in shorter, plainer words. At the simplest level the Simplify button greys out.

![Answer after pressing Simplify, with the level badge, light and dark](v12-ui-images/05-after-simplify.png)

**6. Follow-up thread.** Your question sits in a grey bubble on the right; the answer sits plain on the left. Once you have asked something, the typing box stays open.

![Follow-up question and answer, light and dark](v12-ui-images/06-thread.png)

**7. Info note.** A quiet note replaces the context line when something is worth knowing, here that the chat index is still catching up.

![Info note in the footer, light and dark](v12-ui-images/07-info-note.png)

**8. Error.** A grey banner with a warning icon and bold text, plus one button that fixes the problem. No colour is used; the icon and bold text do the work. There is no follow-up button here.

![Wrong API key error with Open settings, light and dark](v12-ui-images/08-error.png)

**9. First run (no key yet).** A short card explains what is needed, with Open settings and Get a free key.

![First-run card asking for a Gemini key, light and dark](v12-ui-images/09-first-run.png)

**10. Dragging.** Grab the dotted handle (or anywhere on the header) and move the popup anywhere inside the chat window. The quote line keeps reminding you which text it explains once it is away from your selection.

![Popup being dragged by its header, light and dark](v12-ui-images/10-dragging.png)

**11. Narrow window (under 480 px).** The popup becomes a sheet across the bottom of the window, with no drag handle.

![Popup as a bottom sheet in a narrow window, light and dark](v12-ui-images/11-narrow-sheet.png)

## Name and logo

**Decided:** the extension is called **Gloss-AI** everywhere you can see a name: the Chrome toolbar and extensions page, the settings page, the Web Store listing, the README, and the DevTools console menu. "Highlight Explainer" goes away from all of them.

The logo follows the same rule as the popup: no colour, only the dark and light greys. It sits on a rounded square tile, which Chrome shows in the toolbar and on the extensions page. On dark pages (the README in dark mode, the settings page in dark mode) the tile flips to light with a dark mark. Each row below shows the icon at 128, 48, 32 and 16 pixels (16 px is the real toolbar size), then the icon beside the name.

![Three Gloss-AI logo options, light and dark, at four sizes](v12-ui-images/12-logo-options.png)

| Option | Idea | Good at | Weak at |
| --- | --- | --- | --- |
| **A. Highlight G** | A round G with a highlighter swipe through the middle: "G" for Gloss, plus the act of highlighting | Most distinctive; still a clear G at 16 px; links the name to what you do | Says less about explaining or AI |
| **B. Glossed lines** | Lines of text with one word highlighted and a small AI spark | Shows exactly what the extension does | The spark is a common AI symbol; looks like a generic doc icon at 16 px |
| **C. Explain bubble** | A popup bubble holding a highlighted line | Shows the popup and the explaining | Speech bubbles are used by many chat apps, so it is easy to mix up |

**My pick: C**

## Sources

- [Build a draggable element](https://developer.chrome.com/docs/modern-web-guidance/guides/ui-behaviors/drag) (Chrome for Developers): drag handle, 4 px threshold, keeping it inside the window, arrow-key alternative.
- [WCAG 2.2 checklist](https://webaim.org/standards/wcag/wcag22) (WebAIM): 24 × 24 px targets, a non-drag way to move things, focus not hidden.
- [Optimal line length for readability](https://www.uxpin.com/studio/blog/optimal-line-length-for-readability/) (UXPin): 50–75 characters per line, 1.5 line height.
- [Dark mode UI design tips](https://www.toptal.com/designers/ui/dark-mode-ui-design-tips) (Toptal): dark grey instead of black, softer accents, lighter surfaces for higher layers, 4.5:1 contrast.
- Contrast ratios in the colour table were calculated with the WCAG formula.
